import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { TenantSchemaService } from '../database/tenant-schema.service';
import {
  resolvePrimaryRegNo,
  resolveStudentRollNo,
  detectExcelBaseColumns,
  createCohortStudentResolver,
  cleanSubjectAddInfo,
  formatSubjectHeaderLabel,
  buildSubjectLookupMap,
  resolveSubjectFromExcelHeader,
} from '../common/utils/student-identifier.util';
import * as XLSX from 'xlsx';
import type * as ExcelJS from 'exceljs';
import { CreateExamPaperDto, SubmitResultDto } from './dto/examination.dto';
import {
  computePaperScore,
  computeEffectiveMax,
  validatePaperSnapshot,
  generateQuestionsFromBlueprint,
  PaperSnapshot,
  StudentAttempt,
  QuestionDefinition,
  OverAttemptPolicy,
  MarksMode,
  DEFAULT_SCORING_SETTINGS,
} from '@mederp/shared';

@Injectable()
export class ExaminationService {
  private readonly logger = new Logger(ExaminationService.name);
  private static readonly ensuredExamMarksSchemas = new Set<string>();
  private static readonly inFlightExamMarksEnsure = new Map<string, Promise<void>>();
  private static readonly ensuredPaperModeSchemas = new Set<string>();
  private static readonly inFlightPaperModeEnsure = new Map<string, Promise<void>>();

  constructor(private readonly tenantSchemaService: TenantSchemaService) { }

  private async ensurePaperModeColumn(slug: string) {
    const resolved = this.tenantSchemaService.resolveTenantSlug(slug);
    if (!resolved) return;
    const schema = `tenant_${resolved}`;
    if (ExaminationService.ensuredPaperModeSchemas.has(schema)) return;
    if (ExaminationService.inFlightPaperModeEnsure.has(schema)) {
      return await ExaminationService.inFlightPaperModeEnsure.get(schema);
    }

    const promise = (async () => {
      const ds = this.tenantSchemaService.getDataSource();
      try {
        const exists = await ds
          .query(
            `SELECT 1 FROM information_schema.columns
             WHERE table_schema = $1 AND table_name = 'examination_papers' AND column_name = 'exam_mode'
             LIMIT 1`,
            [schema],
          )
          .catch(() => []);
        if (exists.length === 0) {
          await ds
            .query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS exam_mode VARCHAR(30)`)
            .catch(() => { });
        }
        ExaminationService.ensuredPaperModeSchemas.add(schema);
      } finally {
        ExaminationService.inFlightPaperModeEnsure.delete(schema);
      }
    })();

    ExaminationService.inFlightPaperModeEnsure.set(schema, promise);
    return await promise;
  }

  private inferExamModeFromPaper(name?: string, code?: string, paperType?: string): string {
    const hay = `${name || ''} ${code || ''}`.trim();
    if (!hay) return (paperType || '').toUpperCase() === 'PRACTICAL' ? 'INT' : '';
    if (/\b(2nd|second|ii)\s*(sess|sessional)\b|\bsess(?:ional)?[\s\-_]*(?:2|ii)\b/i.test(hay)) return '2ND SESSIONAL';
    if (/\b(1st|first|i)\s*(sess|sessional)\b|\bsess(?:ional)?[\s\-_]*(?:1|i)\b|\bsessional\b/i.test(hay)) return '1ST SESSIONAL';
    if (/\bpre[\s\-_]*u(?:niv(?:ersity)?)?\b/i.test(hay)) return 'PREU';
    if (/\bext[\s\-_]*u(?:niv(?:ersity)?)?\b|\bexternal\s*univ/i.test(hay)) return 'EXTU';
    if (/\bmid[\s\-_]*(?:term|sem)?\b/i.test(hay)) return 'MID';
    if (/\bunit\s*test\b|\bunit\s*exam\b|\but[\s\-_]*[123]?\b|-t\d+\b/i.test(hay)) return 'UT';
    if ((paperType || '').toUpperCase() === 'PRACTICAL' || /\bpractical\b|\blab\b/i.test(hay)) return 'INT';
    return '';
  }

  async createPaper(tenantSlug: string, dto: CreateExamPaperDto, user?: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensurePaperModeColumn(slug);
    const rawExamMode = dto.examMode ?? dto.exam_mode ?? dto.paperMode ?? dto.paper_mode;
    const normalizedExamMode = rawExamMode ? this.normalizeExamTypeKey(rawExamMode) : '';
    const sectionsJson = JSON.stringify(dto.sections || []);
    const userId = user?.userId || user?.sub || user?.id || (dto as any).createdBy || (dto as any).facultyId || null;
    const validUserId = userId && this.isUUID(userId) ? userId : null;
    const rawDeptId = dto.departmentId || dto.department_id;
    let validDeptId = rawDeptId && this.isUUID(rawDeptId) ? rawDeptId : null;
    let finalColgCd = dto.colgCd || dto.colg_cd || null;
    let finalCourseCd = dto.courseCd || dto.course_cd || null;
    let finalBranchCd = dto.branchCd || dto.branch_cd || null;
    let finalBatchCd = dto.batchCd || dto.batch_cd || null;
    let finalSemester = dto.semester || null;
    let finalAcademicYear = dto.academicYear || dto.academic_year || null;
    let validBatchId = dto.batchId && this.isUUID(dto.batchId) ? dto.batchId : null;

    // Resolve Department UUID if not already a UUID or if branch/course maps to a department
    if (!validDeptId && (finalBranchCd || finalCourseCd)) {
      try {
        const foundDept = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id FROM departments WHERE code = $1 OR code = $2 LIMIT 1`,
          [String(finalBranchCd || ''), String(finalCourseCd || '')],
        );
        if (foundDept && foundDept.length > 0) {
          validDeptId = foundDept[0].id;
        }
      } catch { }
    }

    // FIX: If department_id is still not resolved, fall back to the creating faculty's department_id.
    // This ensures papers are always tagged to the correct department even if the frontend omits it.
    if (!validDeptId && validUserId) {
      try {
        const facRows = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT department_id FROM faculty WHERE user_id::text = $1::text AND department_id IS NOT NULL LIMIT 1`,
          [validUserId],
        );
        if (facRows && facRows.length > 0 && facRows[0].department_id) {
          validDeptId = facRows[0].department_id;
        }
      } catch { }
    }

    // Resolve Subject UUID if non-UUID code is provided
    let validSubjId = dto.subjectId && this.isUUID(dto.subjectId) ? dto.subjectId : null;
    let subjRow: any = null;
    try {
      const sTarget = validSubjId || dto.subjectId || dto.code;
      if (sTarget) {
        const foundSubj = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id, course_cd, branch_cd, batch_cd, sem_cd, batch_id, department_id FROM subjects WHERE id::text = $1 OR code = $1 OR $2 ILIKE (code || '%') LIMIT 1`,
          [sTarget, sTarget],
        );
        if (foundSubj && foundSubj.length > 0) {
          validSubjId = foundSubj[0].id;
          subjRow = foundSubj[0];
        }
      }
    } catch { }

    if (subjRow) {
      if (!finalCourseCd && subjRow.course_cd) finalCourseCd = String(subjRow.course_cd);
      if (!finalBranchCd && subjRow.branch_cd) finalBranchCd = String(subjRow.branch_cd);
      if (!finalBatchCd && subjRow.batch_cd) finalBatchCd = String(subjRow.batch_cd);
      if (!finalSemester && subjRow.sem_cd) finalSemester = String(subjRow.sem_cd);
      if (!validBatchId && subjRow.batch_id) validBatchId = subjRow.batch_id;
      if (!validDeptId && subjRow.department_id) validDeptId = subjRow.department_id;
      if (!finalColgCd && slug.toLowerCase().includes('srms')) finalColgCd = '1';
    }

    // Resolve Batch UUID if non-UUID batch is provided
    if (!validBatchId && (dto.batchCd || finalBatchCd)) {
      try {
        const bTarget = dto.batchCd || finalBatchCd;
        const foundBatch = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id FROM batches WHERE batch_cd = $1 OR code = $1 OR name ILIKE ('%' || $1 || '%') LIMIT 1`,
          [bTarget],
        );
        if (foundBatch && foundBatch.length > 0) {
          validBatchId = foundBatch[0].id;
        }
      } catch { }
    }

    try {
      // Validate paper structure & choice groups using shared engine
      if (dto.sections && Array.isArray(dto.sections)) {
        const validation = this.validatePaper({ ...dto, sections: dto.sections });
        if (!validation.isValid) {
          throw new BadRequestException(`Paper validation failed: ${validation.errors.join('; ')}`);
        }
        if (validation.effectiveMaxMarks > 0) {
          dto.maxMarks = validation.effectiveMaxMarks;
          if (!dto.passingMarks || dto.passingMarks === 0) {
            dto.passingMarks = Math.round(validation.effectiveMaxMarks * 0.4);
          }
        }
      }

      const validId = dto.id && this.isUUID(dto.id) ? dto.id : null;
      const existing = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, status, version, created_by FROM examination_papers WHERE ($1::uuid IS NOT NULL AND id = $1::uuid) OR ($2::text IS NOT NULL AND code = $2) LIMIT 1`,
        [validId, dto.code || null],
      );

      if (existing && existing.length > 0) {
        const targetId = existing[0].id;
        const prevStatus = existing[0].status;
        const currentVersion = Number(existing[0].version || 1);
        const ownerId = existing[0].created_by;

        // Confidentiality check: if an existing paper belongs to another faculty, prevent overwrite
        const rawRole = (user?.role || (dto as any).role || '').toUpperCase();
        const isAdmin = rawRole.includes('ADMIN') || rawRole.includes('PRINCIPAL') || rawRole === 'SUPER_ADMIN' || rawRole === 'COLLEGE_ADMIN' || rawRole === 'SUPERADMIN' || rawRole === 'ADMIN';
        const isHod = rawRole === 'HOD' || rawRole === 'HEAD_OF_DEPARTMENT';
        if (ownerId && validUserId && String(ownerId) !== String(validUserId) && !isAdmin && !isHod) {
          throw new BadRequestException('Confidentiality violation: You cannot modify a question paper prepared by another faculty member.');
        }

        let nextStatus = dto.status || prevStatus || 'DRAFT';
        let nextVersion = dto.version ? Number(dto.version) : currentVersion;

        const isApprovedStatus = prevStatus === 'HOD_APPROVED' || prevStatus === 'DQAC_APPROVED' || prevStatus === 'APPROVED' || prevStatus === 'PUBLISHED';
        if (isApprovedStatus && dto.status !== 'ARCHIVED' && !isAdmin) {
          throw new BadRequestException('This question paper has been approved by HOD and is locked against direct edits. Please clone as a new set.');
        }

        if (prevStatus === 'CHANGES_REQUESTED' && dto.status === 'PENDING_HOD_APPROVAL') {
          nextVersion = currentVersion + 1;
        } else if ((prevStatus === 'PUBLISHED' || prevStatus === 'APPROVED') && dto.status !== 'ARCHIVED') {
          // Published papers are immutable; edits create a new version with status DRAFT
          nextVersion = currentVersion + 1;
          nextStatus = 'DRAFT';
        }

        const paperSet = dto.paperSet || dto.paper_set || 'Set A';
        const targetSections = dto.targetSections || dto.target_sections || ['All'];
        const targetSectionsJson = JSON.stringify(Array.isArray(targetSections) ? targetSections : [targetSections]);

        const res = await this.tenantSchemaService.queryInTenant(
          slug,
          `UPDATE examination_papers 
           SET code = COALESCE($1, code), 
               name = COALESCE($2, name), 
               subject_id = COALESCE($3, subject_id), 
               batch_id = COALESCE($4, batch_id), 
               exam_date = COALESCE($5, exam_date), 
               max_marks = COALESCE($6, max_marks), 
               passing_marks = COALESCE($7, passing_marks), 
               type = COALESCE($8, type), 
               duration_minutes = COALESCE($9, duration_minutes), 
               sections = COALESCE($10::jsonb, sections), 
               status = $11, 
               department_id = COALESCE($12, department_id), 
               colg_cd = COALESCE($13, colg_cd),
               course_cd = COALESCE($14, course_cd), 
               branch_cd = COALESCE($15, branch_cd), 
               batch_cd = COALESCE($16, batch_cd), 
               semester = COALESCE($17, semester), 
               section = COALESCE($18, section),
               academic_year = COALESCE($19, academic_year), 
               version = $20, 
               hod_remarks = COALESCE($21, hod_remarks),
               question_remarks = COALESCE($22::jsonb, question_remarks), 
               paper_set = COALESCE($23, paper_set),
               target_sections = COALESCE($24::jsonb, target_sections),
               created_by = COALESCE($25::uuid, created_by),
               exam_mode = COALESCE($26, exam_mode),
               updated_at = NOW()
           WHERE id = $27 RETURNING *`,
          [
            dto.code || null,
            dto.name || null,
            validSubjId,
            validBatchId,
            dto.examDate || null,
            dto.maxMarks !== undefined ? Number(dto.maxMarks) : null,
            dto.passingMarks !== undefined ? Number(dto.passingMarks) : null,
            dto.type || null,
            dto.durationMinutes !== undefined ? Number(dto.durationMinutes) : null,
            (sectionsJson && sectionsJson !== "[]" && sectionsJson !== "{}") ? sectionsJson : (dto.sections ? JSON.stringify(dto.sections) : null),
            nextStatus,
            validDeptId,
            finalColgCd,
            finalCourseCd,
            finalBranchCd,
            finalBatchCd,
            finalSemester || dto.semester || null,
            dto.section || null,
            finalAcademicYear,
            nextVersion,
            dto.hodRemarks || null,
            dto.questionRemarks ? JSON.stringify(dto.questionRemarks) : null,
            paperSet,
            targetSectionsJson,
            validUserId,
            normalizedExamMode || null,
            targetId,
          ],
        );
        return res[0];
      }

      if (!dto.code || !dto.name) {
        throw new BadRequestException("Paper code and name are required to create a new paper.");
      }
      const initialStatus = dto.status || 'DRAFT';
      const initialVersion = dto.version ? Number(dto.version) : 1;
      const qRemarksJson = JSON.stringify(dto.questionRemarks || {});
      const paperSet = dto.paperSet || dto.paper_set || 'Set A';
      const targetSections = dto.targetSections || dto.target_sections || ['All'];
      const targetSectionsJson = JSON.stringify(Array.isArray(targetSections) ? targetSections : [targetSections]);

      const effectiveInsertExamMode =
        normalizedExamMode || this.inferExamModeFromPaper(dto.name, dto.code, dto.type) || null;

      if (validId) {
        const res = await this.tenantSchemaService.queryInTenant(
          slug,
          `INSERT INTO examination_papers (
            id, code, name, subject_id, batch_id, exam_date, max_marks, passing_marks, 
            type, duration_minutes, sections, status, department_id, colg_cd, course_cd, 
            branch_cd, batch_cd, semester, section, academic_year, version, hod_remarks, 
            question_remarks, paper_set, target_sections, created_by, exam_mode, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23::jsonb, $24, $25::jsonb, $26, $27, NOW(), NOW()) RETURNING *`,
          [
            validId,
            dto.code,
            dto.name,
            validSubjId,
            validBatchId,
            dto.examDate || null,
            Number(dto.maxMarks) || 0,
            Number(dto.passingMarks) || 0,
            dto.type || 'THEORY',
            Number(dto.durationMinutes) || 60,
            sectionsJson,
            initialStatus,
            validDeptId,
            finalColgCd,
            finalCourseCd,
            finalBranchCd,
            finalBatchCd,
            finalSemester || dto.semester || null,
            dto.section || null,
            finalAcademicYear,
            initialVersion,
            dto.hodRemarks || null,
            qRemarksJson,
            paperSet,
            targetSectionsJson,
            validUserId,
            effectiveInsertExamMode,
          ],
        );
        return res[0];
      }

      const res = await this.tenantSchemaService.queryInTenant(
        slug,
        `INSERT INTO examination_papers (
          code, name, subject_id, batch_id, exam_date, max_marks, passing_marks, 
          type, duration_minutes, sections, status, department_id, colg_cd, course_cd, 
          branch_cd, batch_cd, semester, section, academic_year, version, hod_remarks, 
          question_remarks, paper_set, target_sections, created_by, exam_mode, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22::jsonb, $23, $24::jsonb, $25, $26, NOW(), NOW()) RETURNING *`,
        [
          dto.code,
          dto.name,
          validSubjId,
          validBatchId,
          dto.examDate || null,
          Number(dto.maxMarks) || 0,
          Number(dto.passingMarks) || 0,
          dto.type || 'THEORY',
          Number(dto.durationMinutes) || 60,
          sectionsJson,
          initialStatus,
          validDeptId,
          finalColgCd,
          finalCourseCd,
          finalBranchCd,
          finalBatchCd,
          finalSemester || dto.semester || null,
          dto.section || null,
          finalAcademicYear,
          initialVersion,
          dto.hodRemarks || null,
          qRemarksJson,
          paperSet,
          targetSectionsJson,
          validUserId,
          effectiveInsertExamMode,
        ],
      );
      return res[0];
    } catch (error: any) {
      this.logger.error(`createPaper error: ${error.message}`, error.stack);
      throw error;
    }
  }

  // ─── Assessment Settings & Pure Scoring Extensions ─────────────────────────

  /**
   * Reads tenant assessment settings (or defaults)
   */
  async getAssessmentSettings(tenantSlug: string) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    try {
      const rows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT settings FROM tenants WHERE slug = $1 LIMIT 1`,
        [slug],
      ).catch(() => []);

      const raw = rows && rows[0]?.settings ? rows[0].settings : {};
      const assessmentSettings = raw.assessment || {};

      return {
        defaultOverAttemptPolicy: assessmentSettings.defaultOverAttemptPolicy || DEFAULT_SCORING_SETTINGS.defaultOverAttemptPolicy,
        defaultMarksMode: assessmentSettings.defaultMarksMode || DEFAULT_SCORING_SETTINGS.defaultMarksMode,
        allowPartialCredit: assessmentSettings.allowPartialCredit !== undefined ? Boolean(assessmentSettings.allowPartialCredit) : DEFAULT_SCORING_SETTINGS.allowPartialCredit,
        enforceUniformChoiceMarks: assessmentSettings.enforceUniformChoiceMarks !== undefined ? Boolean(assessmentSettings.enforceUniformChoiceMarks) : DEFAULT_SCORING_SETTINGS.enforceUniformChoiceMarks,
      };
    } catch {
      return DEFAULT_SCORING_SETTINGS;
    }
  }

  /**
   * Updates tenant assessment settings
   */
  async updateAssessmentSettings(tenantSlug: string, dto: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    try {
      const rows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, settings FROM tenants WHERE slug = $1 LIMIT 1`,
        [slug],
      ).catch(() => []);

      if (rows && rows.length > 0) {
        const id = rows[0].id;
        const current = rows[0].settings || {};
        const updated = {
          ...current,
          assessment: {
            ...(current.assessment || {}),
            ...dto,
          },
        };
        await this.tenantSchemaService.queryInTenant(
          slug,
          `UPDATE tenants SET settings = $1::jsonb, updated_at = NOW() WHERE id = $2`,
          [JSON.stringify(updated), id],
        );
      }
      return await this.getAssessmentSettings(tenantSlug);
    } catch (e: any) {
      this.logger.error(`updateAssessmentSettings error: ${e.message}`);
      return DEFAULT_SCORING_SETTINGS;
    }
  }

  /**
   * Validates paper structure and calculates effective max marks
   */
  validatePaper(paperSnapshot: any) {
    const questionsMap: Record<string, QuestionDefinition> = {};
    if (paperSnapshot.questions) {
      if (Array.isArray(paperSnapshot.questions)) {
        paperSnapshot.questions.forEach((q: any) => { questionsMap[q.id] = q; });
      } else {
        Object.assign(questionsMap, paperSnapshot.questions);
      }
    }

    const normalizedSnapshot: PaperSnapshot = {
      ...paperSnapshot,
      questions: questionsMap,
      sections: Array.isArray(paperSnapshot.sections) ? paperSnapshot.sections : [],
      effectiveMaxMarks: 0,
    };

    const val = validatePaperSnapshot(normalizedSnapshot);
    const eff = computeEffectiveMax(normalizedSnapshot);

    return {
      isValid: val.isValid,
      errors: val.errors,
      warnings: [...val.warnings, ...eff.warnings],
      effectiveMaxMarks: eff.effectiveMax,
    };
  }

  /**
   * Authoritative scoring endpoint using pure shared scoring engine
   */
  async calculateScore(tenantSlug: string, dto: { paperSnapshot: any; studentAttempt: any; settings?: any }) {
    const tenantSettings = await this.getAssessmentSettings(tenantSlug);
    const mergedSettings = { ...tenantSettings, ...(dto.settings || {}) };

    const questionsMap: Record<string, QuestionDefinition> = {};
    if (dto.paperSnapshot.questions) {
      if (Array.isArray(dto.paperSnapshot.questions)) {
        dto.paperSnapshot.questions.forEach((q: any) => { questionsMap[q.id] = q; });
      } else {
        Object.assign(questionsMap, dto.paperSnapshot.questions);
      }
    }

    const normalizedSnapshot: PaperSnapshot = {
      ...dto.paperSnapshot,
      questions: questionsMap,
      sections: Array.isArray(dto.paperSnapshot.sections) ? dto.paperSnapshot.sections : [],
      effectiveMaxMarks: Number(dto.paperSnapshot.max_marks || dto.paperSnapshot.maxMarks || 0),
    };

    return computePaperScore(normalizedSnapshot, dto.studentAttempt, mergedSettings);
  }

  /**
   * Auto-generate questions from blueprint against tenant's question bank
   */
  async autoGenerateBlueprint(tenantSlug: string, dto: { criteria: any[]; seed?: number; subjectId?: string; subjectCode?: string; departmentId?: string }) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    const whereClauses: string[] = [];
    const params: any[] = [];

    if (dto.subjectId) {
      params.push(dto.subjectId);
      whereClauses.push(`q.subject_id::text = $${params.length}::text`);
    } else if (dto.subjectCode) {
      params.push(dto.subjectCode);
      whereClauses.push(`(q.subject_id IN (SELECT id FROM subjects WHERE code = $${params.length}))`);
    }

    if (dto.departmentId) {
      params.push(dto.departmentId);
      whereClauses.push(`q.department_id::text = $${params.length}::text`);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT q.*, 
              u.name AS unit_name, u.code AS unit_code,
              t.name AS topic_name, t.code AS topic_code
       FROM question_bank q
       LEFT JOIN units u ON q.unit_id = u.id
       LEFT JOIN topics t ON q.topic_id = t.id
       ${whereSql}`,
      params,
    );

    const bank: QuestionDefinition[] = (rows || []).map((r: any) => ({
      id: r.id,
      code: r.code,
      text: r.question_text || r.text || '',
      type: r.mode === 'MCQ' ? ('MCQ_SINGLE' as any) : (r.mode === 'DESC' ? ('LONG_ANSWER' as any) : (r.type || ('MCQ_SINGLE' as any))),
      marks: Number(r.max_marks || r.marks || 1),
      topicId: r.topic_id,
      topicName: r.topic_name || r.topic,
      unitId: r.unit_id,
      unitCode: r.unit_code,
      difficulty: r.difficulty_level ? (r.difficulty_level.toUpperCase() as any) : undefined,
      bloomLevel: r.bloom_level ? (r.bloom_level.toUpperCase() as any) : undefined,
      options: [
        r.option_a ? { id: 'A', text: r.option_a, isCorrect: r.correct_option === 'A' } : null,
        r.option_b ? { id: 'B', text: r.option_b, isCorrect: r.correct_option === 'B' } : null,
        r.option_c ? { id: 'C', text: r.option_c, isCorrect: r.correct_option === 'C' } : null,
        r.option_d ? { id: 'D', text: r.option_d, isCorrect: r.correct_option === 'D' } : null,
      ].filter(Boolean) as any,
    }));

    return generateQuestionsFromBlueprint(bank, dto.criteria, dto.seed);
  }

  /**
   * Duplicate paper as next set or template
   */
  async duplicatePaper(tenantSlug: string, paperId: string, user: any, options?: { targetSet?: string; asTemplate?: boolean }) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensurePaperModeColumn(slug);
    const existing = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT * FROM examination_papers WHERE id::text = $1 LIMIT 1`,
      [paperId],
    );

    if (!existing || existing.length === 0) {
      throw new NotFoundException(`Paper with ID ${paperId} not found.`);
    }

    const p = existing[0];
    const targetSet = options?.targetSet || (p.paper_set === 'Set A' ? 'Set B' : (p.paper_set === 'Set B' ? 'Set C' : 'Set D'));
    const isTemplate = Boolean(options?.asTemplate);
    const newCode = `${p.code}-${targetSet.replace(/\s+/g, '')}-${Date.now().toString().slice(-4)}`;
    const newName = `${p.name} (${targetSet})`;

    const insertRes = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO examination_papers (
        code, name, subject_id, batch_id, exam_date, max_marks, passing_marks, 
        type, exam_mode, duration_minutes, sections, status, department_id, colg_cd, course_cd, 
        branch_cd, batch_cd, semester, section, academic_year, version, paper_set, 
        target_sections, created_by, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, 'DRAFT', $12, $13, $14, $15, $16, $17, $18, $19, 1, $20, $21::jsonb, $22, NOW(), NOW())
      RETURNING *`,
      [
        newCode,
        newName,
        p.subject_id,
        p.batch_id,
        p.exam_date,
        p.max_marks,
        p.passing_marks,
        p.type,
        p.exam_mode || this.inferExamModeFromPaper(p.name, p.code, p.type) || null,
        p.duration_minutes,
        JSON.stringify(p.sections || []),
        p.department_id,
        p.colg_cd,
        p.course_cd,
        p.branch_cd,
        p.batch_cd,
        p.semester,
        p.section,
        p.academic_year,
        targetSet,
        JSON.stringify(p.target_sections || ['All']),
        user?.userId || user?.id || p.created_by,
      ],
    );

    return insertRes[0];
  }

  async getPapers(
    tenantSlug: string,
    filters?: {
      status?: string;
      departmentId?: string;
      colgCd?: string;
      courseCd?: string;
      branchCd?: string;
      batchCd?: string;
      semester?: string;
      section?: string;
      facultyId?: string;
      createdBy?: string;
      subjectId?: string;
      role?: string;
      isExplicitDeptFilter?: boolean;
    },
    user?: any,
  ) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensurePaperModeColumn(slug);
    const whereClauses: string[] = [];
    const params: any[] = [];
    let pIdx = 1;

    // ─── ROLE-BASED QUESTION PAPER CONFIDENTIALITY ACCESS CONTROL ───
    // 1. Admin/SuperAdmin/Principal -> full preview across all departments
    // 2. HOD & DQAC of department -> can preview papers from their department
    // 3. Faculty -> STRICT CONFIDENTIALITY: can ONLY view question papers that he/she prepared/submitted.
    //    Once approved, paper shows ONLY to the particular faculty who created it.
    //    Rest of faculties from the same department CANNOT view it under any circumstances.
    const rawRole = (user?.role || filters?.role || '').toUpperCase();
    const isAdmin = rawRole.includes('ADMIN') || rawRole.includes('PRINCIPAL') || rawRole === 'SUPER_ADMIN' || rawRole === 'COLLEGE_ADMIN' || rawRole === 'SUPERADMIN' || rawRole === 'ADMIN';
    const isHod = rawRole === 'HOD' || rawRole === 'HEAD_OF_DEPARTMENT';
    const isDqac = rawRole === 'DQAC';
    const isFaculty = rawRole.includes('FACULTY') || rawRole.includes('TEACHER') || rawRole.includes('INSTRUCTOR') || Boolean(filters?.facultyId);

    const userId = user?.userId || user?.sub || user?.id || filters?.createdBy || filters?.facultyId || null;
    const validUserId = userId && this.isUUID(userId) ? userId : null;

    let hodScope: any = null;

    if (!isAdmin) {
      if (isDqac) {
        // DQAC is the institution-wide Quality Assurance Cell.
        // It audits papers across all departments/courses in the institution.
        // We do NOT restrict DQAC by teacher profile departmentId (which hid papers from other departments).
        // Any explicit department filter in query params is handled by the filters.departmentId check below.
      } else if (isHod) {
        // HOD can view all question papers created by faculty in their department/discipline scope
        hodScope = await this.resolveHodScope(slug, {
          departmentId: filters?.departmentId,
          userId: user?.userId || user?.sub || user?.id,
          empId: user?.emp_id || user?.empId,
          courseCd: filters?.courseCd,
          user,
        });

        if (hodScope.isRestricted && hodScope.departmentIds.length > 0) {
          whereClauses.push(`(
            p.department_id::text = ANY($${pIdx}::text[])
            OR EXISTS (
              SELECT 1 FROM departments d_scope
              WHERE d_scope.id::text = ANY($${pIdx}::text[])
                AND (
                  (p.department_id::text = d_scope.id::text)
                  OR (
                    p.course_cd IS NOT NULL AND d_scope.course_cd IS NOT NULL AND p.course_cd = d_scope.course_cd
                    AND p.branch_cd IS NOT NULL AND d_scope.branch_cd IS NOT NULL AND p.branch_cd = d_scope.branch_cd
                  )
                )
            )
            OR EXISTS (
              SELECT 1 FROM faculty f2
              WHERE (f2.user_id::text = p.created_by::text OR f2.id::text = p.created_by::text OR f2.id::text = p.faculty_id::text)
                AND f2.department_id::text = ANY($${pIdx}::text[])
            )
          )`);
          params.push(hodScope.departmentIds);
          pIdx++;
        }
      } else if (isFaculty) {
        // Faculty strictly sees ONLY their prepared question papers (creator only)
        // Even once DQAC/HOD approved, it only shows to the particular creator faculty.
        // Matches flexibly across UUID, employee ID, and faculty profile.
        const effectiveCreatorId = validUserId || filters?.createdBy || filters?.facultyId || userId;
        if (effectiveCreatorId) {
          whereClauses.push(`(
            p.created_by::text = $${pIdx}
            OR p.created_by::text IN (
              SELECT id::text FROM users WHERE id::text = $${pIdx} OR emp_id = $${pIdx} OR username = $${pIdx}
            )
            OR p.created_by::text IN (
              SELECT user_id::text FROM faculty WHERE id::text = $${pIdx} OR emp_id = $${pIdx}
            )
            OR p.created_by::text IN (
              SELECT id::text FROM faculty WHERE user_id::text = $${pIdx} OR emp_id = $${pIdx}
            )
            OR p.faculty_id::text = $${pIdx}
            OR p.faculty_id::text IN (
              SELECT id::text FROM faculty WHERE id::text = $${pIdx} OR user_id::text = $${pIdx} OR emp_id = $${pIdx}
            )
          )`);
          params.push(String(effectiveCreatorId));
          pIdx++;
        } else {
          // Strict confidentiality: Block leakage if faculty user is unidentifiable
          whereClauses.push(`1 = 0`);
        }
      }
    }

    if (filters?.status && filters.status !== 'ALL') {
      if (filters.status.includes(',')) {
        const statuses = filters.status.split(',').map(s => s.trim().toUpperCase());
        whereClauses.push(`UPPER(p.status) = ANY($${pIdx++})`);
        params.push(statuses);
      } else {
        whereClauses.push(`UPPER(p.status) = UPPER($${pIdx++})`);
        params.push(filters.status.trim());
      }
    }
    if (filters?.departmentId && this.isUUID(filters.departmentId)) {
      // For HOD, hodScope already constrains papers to all departments/branches linked to this HOD.
      // Do not restrict to a single department if it is the HOD profile department or if not an explicit sub-filter
      const isHodProfileDept = isHod && (
        filters.departmentId === user?.departmentId ||
        filters.departmentId === user?.department_id ||
        filters.departmentId === user?.fac_dept_id ||
        filters.departmentId === user?.deptId ||
        (hodScope?.departmentIds && hodScope.departmentIds.includes(filters.departmentId) && !filters.isExplicitDeptFilter)
      );
      if (!isHodProfileDept) {
        whereClauses.push(`p.department_id::text = $${pIdx++}`);
        params.push(filters.departmentId);
      }
    }
    if (filters?.colgCd) {
      whereClauses.push(`p.colg_cd = $${pIdx++}`);
      params.push(filters.colgCd);
    }
    if (filters?.subjectId) {
      whereClauses.push(`(p.subject_id::text = $${pIdx} OR s.code = $${pIdx} OR s.id::text = $${pIdx} OR s2.code = $${pIdx} OR p.code ILIKE ($${pIdx} || '%'))`);
      params.push(filters.subjectId);
      pIdx++;
    }

    if (filters?.courseCd) {
      whereClauses.push(`(p.course_cd = $${pIdx} OR (p.course_cd IS NULL AND (s.course_cd = $${pIdx} OR s2.course_cd = $${pIdx})))`);
      params.push(filters.courseCd);
      pIdx++;
    }
    if (filters?.branchCd) {
      whereClauses.push(`(p.branch_cd = $${pIdx} OR (p.branch_cd IS NULL AND (s.branch_cd = $${pIdx} OR s2.branch_cd = $${pIdx})))`);
      params.push(filters.branchCd);
      pIdx++;
    }
    if (filters?.batchCd) {
      whereClauses.push(`(p.batch_cd = $${pIdx} OR (p.batch_cd IS NULL AND (s.batch_cd = $${pIdx} OR s2.batch_cd = $${pIdx})))`);
      params.push(filters.batchCd);
      pIdx++;
    }
    if (filters?.semester) {
      whereClauses.push(`(p.semester = $${pIdx} OR (p.semester IS NULL AND (s.sem_cd = $${pIdx} OR s2.sem_cd = $${pIdx} OR s.semester ILIKE ('%' || $${pIdx} || '%'))))`);
      params.push(filters.semester);
      pIdx++;
    }
    if (filters?.section) {
      whereClauses.push(`(p.section = $${pIdx} OR p.target_sections::text ILIKE '%All%' OR p.section IS NULL)`);
      params.push(filters.section);
      pIdx++;
    }

    const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    return this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT p.*, 
              c.name as course_name,
              COALESCE(s.name, s2.name) as subject_name, 
              COALESCE(s.code, s2.code) as subject_code, 
              COALESCE(s.course_cd, s2.course_cd) as subject_course_cd,
              COALESCE(s.semester, s2.semester) as subject_semester,
              COALESCE(b.code, b2.code, p.batch_cd) as batch_code,
              COALESCE(b.name, b2.name, CASE WHEN p.batch_cd IS NOT NULL THEN 'Batch ' || p.batch_cd ELSE 'Current Batch' END) as batch_name,
              COALESCE(d.name, d2.name) as department_name
       FROM examination_papers p 
       LEFT JOIN courses c ON p.course_cd = c.course_cd OR p.course_cd = c.code
       LEFT JOIN subjects s ON p.subject_id::text = s.id::text 
       LEFT JOIN subjects s2 ON (p.subject_id IS NULL AND (s2.code = p.code OR p.code ILIKE s2.code || '%') AND s2.code != '')
       LEFT JOIN batches b ON p.batch_id::text = b.id::text 
       LEFT JOIN batches b2 ON (p.batch_id IS NULL AND (p.batch_cd = b2.batch_cd OR p.batch_cd = b2.code))
       LEFT JOIN departments d ON p.department_id::text = d.id::text
       LEFT JOIN departments d2 ON (p.department_id IS NULL AND (p.branch_cd = d2.code OR p.course_cd = d2.code))
       ${whereStr}
       ORDER BY COALESCE(p.updated_at, p.created_at, '1970-01-01'::timestamptz) DESC, p.id DESC`,
      params,
    );
  }

  async getPaperById(tenantSlug: string, id: string, user?: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensurePaperModeColumn(slug);
    const res = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT p.*, 
              c.name as course_name,
              COALESCE(s.name, s2.name) as subject_name, 
              COALESCE(s.code, s2.code) as subject_code, 
              COALESCE(s.course_cd, s2.course_cd) as subject_course_cd,
              COALESCE(s.semester, s2.semester) as subject_semester,
              COALESCE(b.code, b2.code, p.batch_cd) as batch_code,
              COALESCE(b.name, b2.name, CASE WHEN p.batch_cd IS NOT NULL THEN 'Batch ' || p.batch_cd ELSE 'Current Batch' END) as batch_name,
              COALESCE(d.name, d2.name) as department_name
       FROM examination_papers p 
       LEFT JOIN courses c ON p.course_cd = c.course_cd OR p.course_cd = c.code
       LEFT JOIN subjects s ON p.subject_id::text = s.id::text 
       LEFT JOIN subjects s2 ON (p.subject_id IS NULL AND (s2.code = p.code OR p.code ILIKE s2.code || '%') AND s2.code != '')
       LEFT JOIN batches b ON p.batch_id::text = b.id::text 
       LEFT JOIN batches b2 ON (p.batch_id IS NULL AND (p.batch_cd = b2.batch_cd OR p.batch_cd = b2.code))
       LEFT JOIN departments d ON p.department_id::text = d.id::text
       LEFT JOIN departments d2 ON (p.department_id IS NULL AND (p.branch_cd = d2.code OR p.course_cd = d2.code))
       WHERE p.id::text = $1 LIMIT 1`,
      [id],
    );
    const paper = res[0] || null;
    if (!paper) return null;

    // Strict confidentiality check on paper preview
    if (user) {
      const rawRole = (user.role || '').toUpperCase();
      const isAdmin = rawRole.includes('ADMIN') || rawRole.includes('PRINCIPAL') || rawRole === 'SUPER_ADMIN' || rawRole === 'COLLEGE_ADMIN' || rawRole === 'SUPERADMIN' || rawRole === 'ADMIN';
      const isHod = rawRole === 'HOD' || rawRole === 'HEAD_OF_DEPARTMENT';
      const isDqac = rawRole === 'DQAC';
      const isFaculty = rawRole === 'FACULTY' || rawRole === 'TEACHER' || rawRole === 'INSTRUCTOR';
      const userId = user.userId || user.sub || user.id || null;

      if (!isAdmin) {
        if (isHod || isDqac) {
          const targetDept = user.departmentId || user.department;
          if (targetDept && paper.department_id && String(paper.department_id) !== String(targetDept)) {
            throw new BadRequestException('Confidentiality violation: You are not authorized to view question papers outside your department.');
          }
        } else {
          // Strictly creator-only for faculties
          const isCreator = (paper.created_by && userId && String(paper.created_by) === String(userId)) ||
            (paper.faculty_id && userId && String(paper.faculty_id) === String(userId));
          if (!isCreator) {
            throw new BadRequestException('Confidentiality violation: You are not authorized to view a question paper prepared by another faculty member.');
          }
        }
      }
    }

    return paper;
  }

  async submitResult(tenantSlug: string, userId: string | null, dto: SubmitResultDto) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensurePaperModeColumn(slug);
    const validUserId = userId && this.isUUID(userId) ? userId : null;
    const qMarksJson = JSON.stringify(dto.questionMarks || {});
    const subMarksJson = JSON.stringify(dto.subPartMarks || {});
    const practicalMark = Number(dto.practicalMark || 0);

    try {
      // 1. Resolve student UUID from database (by UUID, Roll No, Registration No, or Name)
      let realStudentId: string | null = null;
      const roll = (dto.rollno || dto.studentId || '').trim();
      const reg = (dto.registrationNo || dto.rollno || dto.studentId || '').trim();
      const name = (dto.studentName || '').trim();

      const checkSt = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, name, rollno, registration_no FROM students 
         WHERE (id::text = $1 AND $1 ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
            OR (rollno IS NOT NULL AND LOWER(TRIM(rollno)) = LOWER(TRIM($2)))
            OR (registration_no IS NOT NULL AND LOWER(TRIM(registration_no)) = LOWER(TRIM($2)))
            OR (rollno IS NOT NULL AND LOWER(TRIM(rollno)) = LOWER(TRIM($3)))
            OR (registration_no IS NOT NULL AND LOWER(TRIM(registration_no)) = LOWER(TRIM($3)))
            OR ($4 <> '' AND LOWER(TRIM(COALESCE(name, ''))) = LOWER(TRIM($4)))
         LIMIT 1`,
        [dto.studentId || '', roll, reg, name],
      );

      if (checkSt && checkSt.length > 0) {
        realStudentId = checkSt[0].id;
      }

      // Auto-create student in database if not yet existing
      if (!realStudentId) {
        if (!roll && !reg) {
          throw new BadRequestException('Student roll number or registration number is required.');
        }
        const studentRoll = roll || reg;
        const studentReg = reg || studentRoll;
        const studentName = name || 'Student';

        const existingSt = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id FROM students WHERE registration_no = $1 OR rollno = $2 LIMIT 1`,
          [studentReg, studentRoll],
        );
        if (existingSt && existingSt.length > 0) {
          realStudentId = existingSt[0].id;
        } else {
          const insertSt = await this.tenantSchemaService.queryInTenant(
            slug,
            `INSERT INTO students (registration_no, rollno, name, gender)
             VALUES ($1, $2, $3, 'Male')
             RETURNING id`,
            [studentReg, studentRoll, studentName],
          );
          realStudentId = insertSt[0]?.id;
        }
      }

      // 2. Resolve paper UUID from database (by UUID, Code, or Name)
      let realPaperId: string | null = null;
      let paperRow: any = null;
      let passingMarks = 32;
      let paperMaxMarks = 80;
      let paperSections: any[] = [];
      const paperCodeOrId = dto.paperCode || dto.paperId || '';

      const paperRes = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, name, sections, max_marks, passing_marks, type, exam_mode,
                subject_id, department_id, colg_cd, course_cd, branch_cd, batch_cd, batch_id, semester, section
         FROM examination_papers 
         WHERE (id::text = $1 AND $1 ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
            OR code = $2 
            OR code = $1
            OR name ILIKE $2
         ORDER BY created_at DESC LIMIT 1`,
        [dto.paperId || '', paperCodeOrId],
      );

      if (paperRes && paperRes.length > 0) {
        paperRow = paperRes[0];
        realPaperId = paperRow.id;
        passingMarks = paperRow?.passing_marks ? Number(paperRow.passing_marks) : 32;
        paperMaxMarks = paperRow?.max_marks ? Number(paperRow.max_marks) : 80;
        if (paperRow.sections) {
          paperSections = typeof paperRow.sections === 'string'
            ? JSON.parse(paperRow.sections)
            : paperRow.sections;
        }
      }

      // Auto-create paper if not yet in database
      if (!realPaperId) {
        const requestedMode = this.normalizeExamTypeKey(dto.examMode || dto.exam_mode) ||
          this.inferExamModeFromPaper(dto.paperCode || 'Examination Paper', paperCodeOrId) ||
          null;
        const insertPaper = await this.tenantSchemaService.queryInTenant(
          slug,
          `INSERT INTO examination_papers (code, name, max_marks, passing_marks, type, exam_mode, duration_minutes)
           VALUES ($1, $2, 80, 32, 'THEORY', $3, 60)
           RETURNING *`,
          [paperCodeOrId || 'EXAM-PAPER-01', dto.paperCode || 'Examination Paper', requestedMode],
        );
        paperRow = insertPaper[0] || null;
        realPaperId = paperRow?.id;
        passingMarks = 32;
      }

      // ── Single Source of Truth Scoring Calculation ─────────────────────────
      let scoringBreakdown: any[] = [];
      let countedQuestionIds: string[] = [];
      let ignoredQuestionIds: string[] = [];
      let finalMarksObtained = Number(dto.marksObtained) || 0;
      let effectiveMax = paperMaxMarks;
      let finalPercentage = effectiveMax > 0 ? (finalMarksObtained / effectiveMax) * 100 : 0;
      const skippedIdsList = Array.isArray(dto.skippedQuestionIds) ? dto.skippedQuestionIds : [];
      const skippedIds = new Set(skippedIdsList);

      const hasChoiceRules = Array.isArray(paperSections) && paperSections.some(
        s => (Array.isArray(s.choiceGroups) && s.choiceGroups.length > 0) ||
          s.attemptRule === 'CHOICE' ||
          (Number(s.requiredToAttempt) > 0 && Number(s.requiredToAttempt) < (s.questions?.length || 0))
      );

      if (hasChoiceRules) {
        const qMarks = dto.questionMarks || {};
        const subMarks = dto.subPartMarks || {};
        const studentAnswers: Record<string, any> = {};
        const normalizedSections: any[] = [];
        const normalizedQuestions: Record<string, any> = {};
        let orderIdx = 0;

        for (const sec of paperSections) {
          const secQIds: string[] = [];
          for (const q of (sec.questions || [])) {
            const qId = q.questionId || q.id;
            secQIds.push(qId);
            const qMax = Number(q.customMarks || q.defaultMarks || q.max_marks || q.marks || 2);
            normalizedQuestions[qId] = {
              id: qId,
              marks: qMax,
              type: q.mode || 'DESC',
            };

            const isExplicitlySkipped = skippedIds.has(qId) || qMarks[qId] === 'SKIPPED' || qMarks[qId] === null;
            let scored = 0;
            let isAttempted = false;

            if (!isExplicitlySkipped) {
              if (Array.isArray(q.subQuestions) && q.subQuestions.length > 0) {
                let subSum = 0;
                let anySubAttempted = false;
                for (const sq of q.subQuestions) {
                  const sqKey = `${qId}_${sq.id}`;
                  const sqAltKey = `${qId}___${sq.id}`;
                  const val = subMarks[sqKey] ?? subMarks[sqAltKey] ?? subMarks[sq.id];
                  if (val !== undefined && val !== null && val !== '' && !isNaN(Number(val))) {
                    subSum += Number(val);
                    anySubAttempted = true;
                  }
                }
                if (anySubAttempted) {
                  isAttempted = true;
                  scored = Math.min(qMax, subSum);
                }
              } else {
                const val = qMarks[qId];
                if (val !== undefined && val !== null && val !== '' && !isNaN(Number(val))) {
                  isAttempted = true;
                  scored = Math.min(qMax, Math.max(0, Number(val)));
                }
              }
            }

            studentAnswers[qId] = {
              questionId: qId,
              attempted: isAttempted,
              rawScore: scored,
              paperOrderIndex: orderIdx++,
            };
          }

          normalizedSections.push({
            ...sec,
            questionIds: secQIds,
          });
        }

        const studentAttempt: StudentAttempt = {
          studentId: realStudentId || 'unknown',
          paperId: realPaperId || 'unknown',
          answers: studentAnswers,
        };

        const tenantSettings = await this.getAssessmentSettings(tenantSlug);
        const scoreRes = computePaperScore(
          {
            id: realPaperId || 'unknown',
            code: paperRes?.[0]?.code || paperCodeOrId,
            name: paperRes?.[0]?.name || 'Exam Paper',
            durationMinutes: 60,
            passingMarksPercentage: 40,
            status: 'PUBLISHED' as any,
            version: 1,
            sections: normalizedSections,
            questions: normalizedQuestions,
            effectiveMaxMarks: paperMaxMarks,
          },
          studentAttempt,
          tenantSettings,
        );

        if (scoreRes.isRejected) {
          throw new BadRequestException(
            `Submission rejected by Over-Attempt Policy: ${scoreRes.errors.join('; ')}`,
          );
        }

        finalMarksObtained = scoreRes.obtained;
        effectiveMax = scoreRes.effectiveMax;
        finalPercentage = scoreRes.percentage;
        scoringBreakdown = scoreRes.perGroupBreakdown;
        countedQuestionIds = scoreRes.countedQuestionIds;
        ignoredQuestionIds = scoreRes.ignoredQuestionIds;
      }

      const isPass = finalMarksObtained >= passingMarks;

      // Ensure missing student_results table columns and unique constraint exist in active tenant schema
      try {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `ALTER TABLE student_results ADD COLUMN IF NOT EXISTS question_marks JSONB DEFAULT '{}'::jsonb;
           ALTER TABLE student_results ADD COLUMN IF NOT EXISTS sub_part_marks JSONB DEFAULT '{}'::jsonb;
           ALTER TABLE student_results ADD COLUMN IF NOT EXISTS skipped_question_ids JSONB DEFAULT '[]'::jsonb;
           ALTER TABLE student_results ADD COLUMN IF NOT EXISTS practical_mark NUMERIC(6,2) DEFAULT 0;
           ALTER TABLE student_results ADD COLUMN IF NOT EXISTS eval_status VARCHAR(50) DEFAULT 'EVALUATED';
           ALTER TABLE student_results ADD COLUMN IF NOT EXISTS scoring_breakdown JSONB DEFAULT '[]'::jsonb;
           ALTER TABLE student_results ADD COLUMN IF NOT EXISTS counted_question_ids JSONB DEFAULT '[]'::jsonb;
           ALTER TABLE student_results ADD COLUMN IF NOT EXISTS ignored_question_ids JSONB DEFAULT '[]'::jsonb;
           ALTER TABLE student_results ADD COLUMN IF NOT EXISTS effective_max NUMERIC(6,2);
           ALTER TABLE student_results ADD COLUMN IF NOT EXISTS percentage NUMERIC(6,2);
           CREATE UNIQUE INDEX IF NOT EXISTS uq_student_results_stud_paper_attempt ON student_results (student_id, paper_id, attempt_number);`
        );
      } catch (e) { }

      const res = await this.tenantSchemaService.queryInTenant(
        slug,
        `INSERT INTO student_results (
           student_id, paper_id, marks_obtained, is_pass, attempt_number, entered_by, 
           question_marks, sub_part_marks, practical_mark, scoring_breakdown, 
           counted_question_ids, ignored_question_ids, effective_max, percentage,
           skipped_question_ids
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10::jsonb, $11::jsonb, $12::jsonb, $13, $14, $15::jsonb)
         ON CONFLICT (student_id, paper_id, attempt_number)
         DO UPDATE SET 
           marks_obtained = EXCLUDED.marks_obtained, 
           is_pass = EXCLUDED.is_pass, 
           question_marks = EXCLUDED.question_marks,
           sub_part_marks = EXCLUDED.sub_part_marks,
           practical_mark = EXCLUDED.practical_mark,
           scoring_breakdown = EXCLUDED.scoring_breakdown,
           counted_question_ids = EXCLUDED.counted_question_ids,
           ignored_question_ids = EXCLUDED.ignored_question_ids,
           effective_max = EXCLUDED.effective_max,
           percentage = EXCLUDED.percentage,
           skipped_question_ids = EXCLUDED.skipped_question_ids,
           created_at = NOW()
         RETURNING *`,
        [
          realStudentId,
          realPaperId,
          finalMarksObtained,
          isPass,
          dto.attemptNumber || 1,
          validUserId,
          qMarksJson,
          subMarksJson,
          practicalMark,
          JSON.stringify(scoringBreakdown),
          JSON.stringify(countedQuestionIds),
          JSON.stringify(ignoredQuestionIds),
          effectiveMax,
          finalPercentage,
          JSON.stringify(skippedIdsList),
        ],
      );
      const effectiveReportMax = effectiveMax > 0 ? effectiveMax : paperMaxMarks;
      const syncedMeta = await this.syncEvaluatedResultToExamMarksBulk(
        slug,
        validUserId,
        realStudentId,
        paperRow,
        dto,
        finalMarksObtained,
        effectiveReportMax,
      ).catch((err) => {
        this.logger.warn(`exam_marks_bulk sync skipped: ${err?.message || err}`);
        return { synced: false, examMode: null };
      });

      return {
        ...(res[0] || {}),
        exam_mode: syncedMeta.examMode || paperRow?.exam_mode || null,
        report_synced: Boolean(syncedMeta.synced),
      };
    } catch (error: any) {
      this.logger.error(`submitResult error: ${error.message}`, error.stack);
      throw new BadRequestException(error.message || String(error));
    }
  }

  private async resolveSubjectForPaper(
    schema: string,
    candidateIdOrCode: string | null | undefined,
    paperCode?: string | null,
    paperName?: string | null,
    paperCourseCd?: string | null,
    paperSemester?: string | null,
  ): Promise<any | null> {
    const ds = this.tenantSchemaService.getDataSource();
    const subjects: any[] = await ds
      .query(
        `SELECT id, code, name, sub_addinfo, course_cd, branch_cd, department_id, batch_id, semester, sem_cd
         FROM "${schema}".subjects WHERE COALESCE(is_active, true) = true`,
      )
      .catch(() =>
        ds
          .query(
            `SELECT id, code, name, course_cd, branch_cd, department_id, semester
             FROM "${schema}".subjects WHERE COALESCE(is_active, true) = true`,
          )
          .catch(() => []),
      );
    if (!subjects || subjects.length === 0) return null;

    const cand = String(candidateIdOrCode || '').trim().toLowerCase();
    const pCode = String(paperCode || '').trim().toLowerCase();
    const pName = String(paperName || '').trim().toLowerCase();
    const pCourse = String(paperCourseCd || '').trim().toLowerCase();
    const pSem = String(paperSemester || '').replace(/\D/g, '').trim();

    if (cand) {
      const byId = subjects.find((s) => String(s.id || '').toLowerCase() === cand);
      if (byId) return byId;
      const byExactCode = subjects.find((s) => String(s.code || '').trim().toLowerCase() === cand);
      if (byExactCode) return byExactCode;
    }

    if (pCode) {
      const prefixMatches = subjects
        .filter((s) => {
          const sc = String(s.code || '').trim().toLowerCase();
          return sc.length >= 2 && (pCode === sc || pCode.startsWith(`${sc}-`) || pCode.startsWith(`${sc}_`) || pCode.startsWith(sc));
        })
        .sort((a, b) => {
          const aScore =
            (pCourse && String(a.course_cd || '').toLowerCase() === pCourse ? 4 : 0) +
            (pSem && String(a.sem_cd || a.semester || '').replace(/\D/g, '') === pSem ? 2 : 0) +
            String(a.code || '').length / 100;
          const bScore =
            (pCourse && String(b.course_cd || '').toLowerCase() === pCourse ? 4 : 0) +
            (pSem && String(b.sem_cd || b.semester || '').replace(/\D/g, '') === pSem ? 2 : 0) +
            String(b.code || '').length / 100;
          return bScore - aScore;
        });
      if (prefixMatches[0]) return prefixMatches[0];
    }

    if (pName) {
      const nameMatches = subjects
        .filter((s) => {
          const sn = String(s.name || '').trim().toLowerCase();
          return sn.length >= 4 && pName.includes(sn);
        })
        .sort((a, b) => {
          const aScore =
            (pCourse && String(a.course_cd || '').toLowerCase() === pCourse ? 50 : 0) +
            (pSem && String(a.sem_cd || a.semester || '').replace(/\D/g, '') === pSem ? 25 : 0) +
            String(a.name || '').length;
          const bScore =
            (pCourse && String(b.course_cd || '').toLowerCase() === pCourse ? 50 : 0) +
            (pSem && String(b.sem_cd || b.semester || '').replace(/\D/g, '') === pSem ? 25 : 0) +
            String(b.name || '').length;
          return bScore - aScore;
        });
      if (nameMatches[0]) return nameMatches[0];
    }

    return null;
  }

  private async syncEvaluatedResultToExamMarksBulk(
    slug: string,
    markedByUserId: string | null,
    studentId: string | null,
    paperRow: any,
    dto: SubmitResultDto,
    marksObtained: number,
    totalMarks: number,
  ): Promise<{ synced: boolean; examMode: string | null }> {
    if (!studentId || !paperRow) {
      return { synced: false, examMode: null };
    }

    const schema = `tenant_${slug}`;
    const explicitMode = this.normalizeExamTypeKey(dto.examMode || dto.exam_mode || paperRow.exam_mode);
    const effectiveExamMode =
      explicitMode ||
      this.inferExamModeFromPaper(paperRow.name, paperRow.code, paperRow.type);
    if (!effectiveExamMode) {
      return { synced: false, examMode: null };
    }

    if (!paperRow.exam_mode && paperRow.id) {
      await this.tenantSchemaService
        .queryInTenant(
          slug,
          `UPDATE examination_papers SET exam_mode = $1 WHERE id::text = $2 AND COALESCE(exam_mode, '') = ''`,
          [effectiveExamMode, String(paperRow.id)],
        )
        .catch(() => { });
    }

    const subjRow = await this.resolveSubjectForPaper(
      schema,
      dto.subjectId || dto.subject_id || paperRow.subject_id || dto.subjectCode || dto.subject_code,
      paperRow.code,
      paperRow.name,
      paperRow.course_cd,
      paperRow.semester,
    );
    if (!subjRow?.id) {
      return { synced: false, examMode: effectiveExamMode };
    }

    const ds = this.tenantSchemaService.getDataSource();
    const stuCtxRows = await ds
      .query(
        `SELECT s.id, s.course_cd, s.branch_id, s.department_id, s.batch_id, s.batch_cd,
                s.admission_year, s.section_id,
                sa.course_code AS sa_course_code,
                sa.branch_code AS sa_branch_code,
                sa.batch_code AS sa_batch_code,
                sec.code AS sec_code,
                sec.name AS sec_name
         FROM "${schema}".students s
         LEFT JOIN "${schema}".student_admissions sa ON sa.student_id::text = s.id::text
         LEFT JOIN "${schema}".sections sec ON sec.id::text = s.section_id::text
         WHERE s.id::text = $1
         LIMIT 1`,
        [String(studentId)],
      )
      .catch(() =>
        ds
          .query(
            `SELECT id, course_cd, branch_id, department_id, batch_id, batch_cd, admission_year, section_id
             FROM "${schema}".students WHERE id::text = $1 LIMIT 1`,
            [String(studentId)],
          )
          .catch(() => []),
      );
    const stuCtx = stuCtxRows[0] || {};

    const courseCd = String(
      paperRow.course_cd || subjRow.course_cd || stuCtx.course_cd || stuCtx.sa_course_code || '',
    ).trim();

    let branchCd = String(
      paperRow.branch_cd || subjRow.branch_cd || stuCtx.sa_branch_code || '',
    ).trim();
    if (!branchCd || this.isUUID(branchCd)) {
      const deptCandidate = subjRow.department_id || paperRow.department_id || stuCtx.department_id || stuCtx.branch_id;
      if (deptCandidate) {
        const deptRows = await ds
          .query(
            `SELECT code, branch_cd FROM "${schema}".departments WHERE id::text = $1 LIMIT 1`,
            [String(deptCandidate)],
          )
          .catch(() => []);
        branchCd = String(deptRows[0]?.branch_cd || deptRows[0]?.code || branchCd || '').trim();
      }
    }

    let batchCd = String(
      paperRow.batch_cd || subjRow.batch_cd || stuCtx.batch_cd || stuCtx.sa_batch_code || '',
    ).trim();
    if (!batchCd || this.isUUID(batchCd)) {
      const batchCandidate = batchCd || paperRow.batch_id || subjRow.batch_id || stuCtx.batch_id;
      if (batchCandidate) {
        const bRows = await ds
          .query(
            `SELECT batch_cd, code, year FROM "${schema}".batches WHERE id::text = $1 LIMIT 1`,
            [String(batchCandidate)],
          )
          .catch(() => []);
        batchCd = String(bRows[0]?.batch_cd || bRows[0]?.code || bRows[0]?.year || stuCtx.admission_year || '').trim();
      }
    }

    const semCd =
      String(paperRow.semester || subjRow.sem_cd || subjRow.semester || '1')
        .replace(/\D/g, '')
        .trim() || '1';

    let secCd = String(paperRow.section || '').trim();
    if (!secCd || /^all(\s+sections)?$/i.test(secCd)) {
      secCd = String(stuCtx.sec_code || stuCtx.sec_name || 'ALL').trim() || 'ALL';
    }

    await this.ensureExamMarksTable(slug);

    const obtVal = Math.max(0, Number(Number(marksObtained || 0).toFixed(2)));
    const totVal = Math.max(0.01, Number(Number(totalMarks || 100).toFixed(2)));

    await ds.query(
      `INSERT INTO "${schema}".exam_marks_bulk (
         id, student_id, subject_id, subject_code, exam_type, obt_marks, total_marks,
         course_cd, branch_cd, batch_cd, sem_cd, sec_cd, marked_by, created_at, updated_at
       ) VALUES (
         gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW(), NOW()
       )
       ON CONFLICT (student_id, subject_id, exam_type, sem_cd)
       DO UPDATE SET
         subject_code = EXCLUDED.subject_code,
         obt_marks = EXCLUDED.obt_marks,
         total_marks = EXCLUDED.total_marks,
         course_cd = COALESCE(NULLIF(EXCLUDED.course_cd, ''), "${schema}".exam_marks_bulk.course_cd),
         branch_cd = COALESCE(NULLIF(EXCLUDED.branch_cd, ''), "${schema}".exam_marks_bulk.branch_cd),
         batch_cd = COALESCE(NULLIF(EXCLUDED.batch_cd, ''), "${schema}".exam_marks_bulk.batch_cd),
         sec_cd = COALESCE(NULLIF(EXCLUDED.sec_cd, ''), "${schema}".exam_marks_bulk.sec_cd),
         marked_by = EXCLUDED.marked_by,
         updated_at = NOW()`,
      [
        studentId,
        subjRow.id,
        String(subjRow.code || paperRow.code || ''),
        effectiveExamMode,
        obtVal,
        totVal,
        courseCd || null,
        branchCd || null,
        batchCd || null,
        semCd,
        secCd,
        markedByUserId,
      ],
    );

    return { synced: true, examMode: effectiveExamMode };
  }

  private async fetchSyncedPaperResultsForMarksReport(slug: string, studentId?: string): Promise<any[]> {
    const schema = `tenant_${slug}`;
    const ds = this.tenantSchemaService.getDataSource();
    const params: any[] = [];
    const studentFilter = studentId ? `AND r.student_id::text = $1` : '';
    if (studentId) params.push(String(studentId));

    return ds
      .query(
        `SELECT r.id, r.student_id::text AS student_id, p.subject_id::text AS subject_id,
                COALESCE(NULLIF(sub.code, ''), p.code, p.subject_id::text) AS subject_code,
                COALESCE(NULLIF(sub.sub_addinfo, ''), '') AS subject_addinfo,
                COALESCE(sub.name, p.name, p.code, 'Subject') AS subject_name,
                sub.department_id::text AS sub_department_id,
                sub.course_cd AS sub_course_cd,
                sub.branch_cd AS sub_branch_cd,
                sub.semester AS sub_semester,
                UPPER(TRIM(p.exam_mode)) AS exam_type,
                r.marks_obtained AS obt_marks,
                COALESCE(NULLIF(r.effective_max, 0), NULLIF(p.max_marks, 0), 100) AS total_marks,
                COALESCE(NULLIF(p.course_cd, ''), sub.course_cd, st.course_cd, sa.course_code, '') AS course_cd,
                COALESCE(NULLIF(p.branch_cd, ''), sub.branch_cd, sa.branch_code, '') AS branch_cd,
                COALESCE(NULLIF(p.batch_cd, ''), st.batch_cd, sa.batch_code, st.admission_year::text, '') AS batch_cd,
                COALESCE(NULLIF(regexp_replace(COALESCE(p.semester::text, sub.semester::text, '1'), '[^0-9]', '', 'g'), ''), '1') AS sem_cd,
                COALESCE(NULLIF(NULLIF(p.section, ''), 'All'), sec.code, sec.name, 'ALL') AS sec_cd,
                r.entered_by::text AS marked_by,
                COALESCE(r.updated_at, r.created_at) AS updated_at,
                st.rollno, st.registration_no, st.name AS student_name,
                st.department_id::text AS st_department_id,
                COALESCE(sa.branch_id::text, st.branch_id::text) AS st_branch_id,
                sa.branch_code AS sa_branch_code,
                sa.branch_name AS sa_branch_name,
                COALESCE(sa.batch_id::text, st.batch_id::text) AS st_batch_id,
                st.section_id::text AS st_section_id,
                sec.code AS st_section_code,
                sec.name AS st_section_name
         FROM "${schema}".student_results r
         JOIN "${schema}".examination_papers p ON p.id::text = r.paper_id::text
         JOIN "${schema}".students st ON st.id::text = r.student_id::text
         LEFT JOIN "${schema}".subjects sub ON sub.id::text = p.subject_id::text
         LEFT JOIN "${schema}".sections sec ON sec.id::text = st.section_id::text
         LEFT JOIN (
           SELECT DISTINCT ON (student_id::text)
                  student_id::text AS student_id_txt,
                  course_code, branch_id, branch_code, branch_name, batch_id, batch_code
           FROM "${schema}".student_admissions
           ORDER BY student_id::text
         ) sa ON sa.student_id_txt = st.id::text
         WHERE COALESCE(st.is_active, true) = true
           AND COALESCE(TRIM(p.exam_mode), '') <> ''
           AND p.subject_id IS NOT NULL
           ${studentFilter}
         ORDER BY COALESCE(r.updated_at, r.created_at) DESC`,
        params,
      )
      .catch(() =>
        ds
          .query(
            `SELECT r.id, r.student_id::text AS student_id, p.subject_id::text AS subject_id,
                    COALESCE(NULLIF(sub.code, ''), p.code, p.subject_id::text) AS subject_code,
                    '' AS subject_addinfo,
                    COALESCE(sub.name, p.name, p.code, 'Subject') AS subject_name,
                    sub.department_id::text AS sub_department_id,
                    sub.course_cd AS sub_course_cd,
                    sub.branch_cd AS sub_branch_cd,
                    sub.semester AS sub_semester,
                    UPPER(TRIM(p.exam_mode)) AS exam_type,
                    r.marks_obtained AS obt_marks,
                    COALESCE(NULLIF(r.effective_max, 0), NULLIF(p.max_marks, 0), 100) AS total_marks,
                    COALESCE(NULLIF(p.course_cd, ''), sub.course_cd, st.course_cd, '') AS course_cd,
                    COALESCE(NULLIF(p.branch_cd, ''), sub.branch_cd, '') AS branch_cd,
                    COALESCE(NULLIF(p.batch_cd, ''), st.batch_cd, st.admission_year::text, '') AS batch_cd,
                    COALESCE(NULLIF(regexp_replace(COALESCE(p.semester::text, sub.semester::text, '1'), '[^0-9]', '', 'g'), ''), '1') AS sem_cd,
                    COALESCE(NULLIF(NULLIF(p.section, ''), 'All'), 'ALL') AS sec_cd,
                    r.entered_by::text AS marked_by,
                    r.created_at AS updated_at,
                    st.rollno, st.registration_no, st.name AS student_name,
                    st.department_id::text AS st_department_id,
                    st.branch_id::text AS st_branch_id,
                    '' AS sa_branch_code,
                    '' AS sa_branch_name,
                    st.batch_id::text AS st_batch_id,
                    '' AS st_section_id,
                    '' AS st_section_code,
                    '' AS st_section_name
             FROM "${schema}".student_results r
             JOIN "${schema}".examination_papers p ON p.id::text = r.paper_id::text
             JOIN "${schema}".students st ON st.id::text = r.student_id::text
             LEFT JOIN "${schema}".subjects sub ON sub.id::text = p.subject_id::text
             WHERE COALESCE(st.is_active, true) = true
               AND COALESCE(TRIM(p.exam_mode), '') <> ''
               AND p.subject_id IS NOT NULL
               ${studentFilter}
             ORDER BY r.created_at DESC`,
            params,
          )
          .catch(() => []),
      );
  }

  private mergeSyncedPaperRows(bulkRows: any[], paperResultRows: any[]): any[] {
    if (!paperResultRows || paperResultRows.length === 0) return bulkRows;
    const seen = new Set<string>();
    const makeKey = (r: any) => {
      const sem = String(r.sem_cd || '1').replace(/\D/g, '').trim() || '1';
      return `${String(r.student_id || '')}::${String(r.subject_id || '')}::${this.normalizeExamTypeKey(r.exam_type)}::${sem}`;
    };
    for (const r of bulkRows) {
      seen.add(makeKey(r));
    }
    const merged = [...bulkRows];
    for (const r of paperResultRows) {
      const exKey = this.normalizeExamTypeKey(r.exam_type);
      if (!exKey) continue;
      const k = makeKey({ ...r, exam_type: exKey });
      if (seen.has(k)) continue;
      seen.add(k);
      merged.push({ ...r, exam_type: exKey });
    }
    return merged;
  }

  async getResults(tenantSlug: string, paperId?: string, studentId?: string) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    let sql = `SELECT r.*, s.name as student_name, s.registration_no, s.rollno, s.photo_url, s.batch_cd, s.course_cd,
                      p.name as paper_name, p.code as paper_code, p.max_marks, p.passing_marks, p.type as paper_type, p.exam_mode, p.sections,
                      p.subject_id,
                      COALESCE(sub.name, p.name) as subject_name,
                      COALESCE(sub.sem_cd, sub.semester, '3') as sem_cd,
                      COALESCE(sub.semester, sub.sem_cd, '3') as semester
               FROM student_results r
               LEFT JOIN students s ON r.student_id::text = s.id::text
               LEFT JOIN examination_papers p ON r.paper_id::text = p.id::text
               LEFT JOIN subjects sub ON p.subject_id::text = sub.id::text
               WHERE 1=1`;
    const params: any[] = [];

    if (paperId && paperId.trim() !== '') {
      params.push(paperId.trim());
      sql += ` AND (r.paper_id::text = $${params.length} OR p.code = $${params.length} OR p.id::text = $${params.length})`;
    }
    if (studentId && studentId.trim() !== '') {
      params.push(studentId.trim());
      sql += ` AND (r.student_id::text = $${params.length} OR s.rollno = $${params.length} OR s.registration_no = $${params.length} OR s.id::text = $${params.length})`;
    }

    sql += ` ORDER BY r.created_at DESC`;
    return this.tenantSchemaService.queryInTenant(slug, sql, params);
  }


  async getStudentMarks(tenantSlug: string, identifier: string) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    const cleanId = (identifier || '').trim();
    if (!cleanId) return [];

    return this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT r.*, 
              COALESCE(p.name, 'Internal Assessment') as paper_name, 
              COALESCE(p.code, 'ASSESS') as paper_code, 
              COALESCE(p.max_marks, 100) as max_marks, 
              COALESCE(p.passing_marks, 40) as passing_marks, 
              COALESCE(p.type, 'THEORY') as paper_type, 
              p.exam_mode,
              p.sections, 
              COALESCE(sub.name, p.name, 'Academic Subject') as subject_name,
              COALESCE(sub.sem_cd, sub.semester, '3') as sem_cd,
              COALESCE(sub.semester, sub.sem_cd, '3') as semester,
              s.name as student_name,
              s.rollno,
              s.registration_no
       FROM student_results r
       LEFT JOIN students s ON r.student_id::text = s.id::text
       LEFT JOIN examination_papers p ON r.paper_id::text = p.id::text
       LEFT JOIN subjects sub ON p.subject_id::text = sub.id::text
       WHERE (s.rollno IS NOT NULL AND LOWER(TRIM(s.rollno)) = LOWER(TRIM($1)))
          OR (s.registration_no IS NOT NULL AND LOWER(TRIM(s.registration_no)) = LOWER(TRIM($1)))
          OR s.id::text = $1
          OR r.student_id::text = $1
          OR ($1 <> '' AND LOWER(TRIM(COALESCE(s.name, ''))) = LOWER(TRIM($1)))
       ORDER BY r.created_at DESC`,
      [cleanId],
    );
  }

  // ─── Question Bank Methods ────────────────────────────────────────────────
  private isUUID(str?: string): boolean {
    if (!str) return false;
    return /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(str);
  }

  async createQuestion(tenantSlug: string, dto: any, user?: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);

    // 1. Ensure table schema columns exist
    await this.tenantSchemaService.queryInTenant(
      slug,
      `ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS image_url TEXT;
       ALTER TABLE question_bank ALTER COLUMN image_url TYPE TEXT;
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS created_by UUID;
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS subtopic_id UUID;
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS subtopic_name VARCHAR(250);
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS sub_topic_id UUID;
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS sub_topic_code VARCHAR(100);
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS unit_id UUID;
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS unit_code VARCHAR(100);
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS unit_name VARCHAR(250);
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS topic_id UUID;
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS topic_code VARCHAR(100);
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS competency_id UUID;
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS competency_code VARCHAR(100);
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS topic VARCHAR(250);
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50);
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS batch_cd VARCHAR(50);
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS semester VARCHAR(50);
       ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS section VARCHAR(50);`
    );

    // 2. Resolve Subject (UUID or Code)
    let resolvedSubjectId: string | null = null;
    let resolvedSubjectCode: string | null = null;
    let resolvedSubjectName: string | null = null;
    const rawSubject = dto.subjectId || dto.subject_id || dto.subjectCode || dto.subject_code;
    if (rawSubject) {
      if (this.isUUID(rawSubject)) {
        const subRows = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id, code, name FROM subjects WHERE id = $1 LIMIT 1`,
          [rawSubject]
        );
        if (subRows && subRows.length > 0) {
          resolvedSubjectId = subRows[0].id;
          resolvedSubjectCode = subRows[0].code;
          resolvedSubjectName = subRows[0].name;
        } else {
          resolvedSubjectId = rawSubject;
        }
      } else {
        const subRows = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id, code, name FROM subjects WHERE code = $1 OR code ILIKE $1 OR name ILIKE $1 LIMIT 1`,
          [rawSubject]
        );
        if (subRows && subRows.length > 0) {
          resolvedSubjectId = subRows[0].id;
          resolvedSubjectCode = subRows[0].code;
          resolvedSubjectName = subRows[0].name;
        }
      }
    }

    // 3. Resolve Unit and validate hierarchy (Unit -> Subject)
    let resolvedUnitId: string | null = null;
    let resolvedUnitCode = dto.unitCode || dto.unit_code || null;
    let resolvedUnitName = dto.unitName || dto.unit_name || null;
    const rawUnit = dto.unitId || dto.unit_id || dto.unitCode || dto.unit_code;
    if (rawUnit) {
      let unitRows: any[] = [];
      if (this.isUUID(rawUnit)) {
        unitRows = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id, code, name, subject_id, subject_code FROM units WHERE id = $1 LIMIT 1`,
          [rawUnit]
        );
      } else {
        unitRows = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id, code, name, subject_id, subject_code FROM units 
           WHERE (code = $1 OR code ILIKE $1 OR name ILIKE $1) 
             AND (subject_id = $2::text OR subject_code = $3 OR $2::text IS NULL) 
           LIMIT 1`,
          [rawUnit, resolvedSubjectId, resolvedSubjectCode || rawSubject]
        );
        if (!unitRows.length) {
          unitRows = await this.tenantSchemaService.queryInTenant(
            slug,
            `SELECT id, code, name, subject_id, subject_code FROM units WHERE code = $1 OR code ILIKE $1 OR name ILIKE $1 LIMIT 1`,
            [rawUnit]
          );
        }
      }

      if (unitRows && unitRows.length > 0) {
        const u = unitRows[0];
        resolvedUnitId = u.id;
        resolvedUnitCode = u.code || resolvedUnitCode;
        resolvedUnitName = u.name || resolvedUnitName;

        // Hierarchy validation: verify Unit belongs to Subject
        if (resolvedSubjectId && u.subject_id) {
          const matchSub = String(u.subject_id).toLowerCase() === String(resolvedSubjectId).toLowerCase() ||
            (resolvedSubjectCode && String(u.subject_code).toLowerCase() === String(resolvedSubjectCode).toLowerCase()) ||
            (rawSubject && String(u.subject_id).toLowerCase() === String(rawSubject).toLowerCase()) ||
            (rawSubject && String(u.subject_code).toLowerCase() === String(rawSubject).toLowerCase());
          if (!matchSub) {
            this.logger.warn(`Unit '${resolvedUnitCode || u.name}' subject mismatch warning with subject '${resolvedSubjectCode || rawSubject}'`);
          }
        }
      } else if (this.isUUID(dto.unitId || dto.unit_id)) {
        resolvedUnitId = dto.unitId || dto.unit_id;
      }
    }

    // 4. Resolve Topic and validate hierarchy (Topic -> Unit)
    let resolvedTopicId: string | null = null;
    let resolvedTopicCode = dto.topicCode || dto.topic_code || null;
    let resolvedTopicName = dto.topic || null;
    const rawTopic = dto.topicId || dto.topic_id || dto.topicCode || dto.topic_code || dto.topic;
    if (rawTopic) {
      let topicRows: any[] = [];
      if (this.isUUID(rawTopic)) {
        topicRows = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id, code, name, unit_id, unit_code, subject_id, subject_code FROM topics WHERE id = $1 LIMIT 1`,
          [rawTopic]
        );
      } else {
        topicRows = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id, code, name, unit_id, unit_code, subject_id, subject_code FROM topics 
           WHERE (code = $1 OR code ILIKE $1 OR name ILIKE $1) 
             AND (unit_id = $2::text OR unit_code = $3 OR $2::text IS NULL)
           LIMIT 1`,
          [rawTopic, resolvedUnitId, resolvedUnitCode]
        );
        if (!topicRows.length) {
          topicRows = await this.tenantSchemaService.queryInTenant(
            slug,
            `SELECT id, code, name, unit_id, unit_code, subject_id, subject_code FROM topics WHERE code = $1 OR code ILIKE $1 OR name ILIKE $1 LIMIT 1`,
            [rawTopic]
          );
        }
      }

      if (topicRows && topicRows.length > 0) {
        const t = topicRows[0];
        resolvedTopicId = t.id;
        resolvedTopicCode = t.code || resolvedTopicCode;
        resolvedTopicName = t.name || resolvedTopicName;

        // Hierarchy validation: verify Topic belongs to Unit
        if (resolvedUnitId && t.unit_id) {
          const matchUnit = String(t.unit_id).toLowerCase() === String(resolvedUnitId).toLowerCase() ||
            (resolvedUnitCode && String(t.unit_code).toLowerCase() === String(resolvedUnitCode).toLowerCase()) ||
            (rawUnit && String(t.unit_id).toLowerCase() === String(rawUnit).toLowerCase()) ||
            (rawUnit && String(t.unit_code).toLowerCase() === String(rawUnit).toLowerCase());
          if (!matchUnit) {
            this.logger.warn(`Topic '${resolvedTopicName || t.code}' unit mismatch warning with unit '${resolvedUnitCode || 'selected'}'`);
          }
        }
      } else if (this.isUUID(dto.topicId || dto.topic_id)) {
        resolvedTopicId = dto.topicId || dto.topic_id;
      }
    }

    // 5. Resolve Subtopic / Competency and validate hierarchy (Subtopic -> Topic)
    let resolvedCompId: string | null = null;
    let resolvedCompCode = dto.competencyCode || dto.competency_code || dto.subTopicCode || dto.sub_topic_code || null;
    let resolvedCompName: string | null = null;
    const rawSubTopic = dto.subTopicId || dto.sub_topic_id || dto.subtopicId || dto.subtopic_id || dto.competencyId || dto.competency_id || dto.competencyCode || dto.competency_code || dto.subTopicCode || dto.sub_topic_code;
    if (rawSubTopic) {
      let compRows: any[] = [];
      if (this.isUUID(rawSubTopic)) {
        compRows = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id, code, name, topic_id, topic_code, unit_id, unit_code FROM competencies WHERE id = $1 LIMIT 1`,
          [rawSubTopic]
        );
      } else {
        compRows = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id, code, name, topic_id, topic_code, unit_id, unit_code FROM competencies 
           WHERE (code = $1 OR code ILIKE $1 OR name ILIKE $1) 
             AND (topic_id = $2::text OR topic_code = $3 OR $2::text IS NULL)
           LIMIT 1`,
          [rawSubTopic, resolvedTopicId, resolvedTopicCode]
        );
        if (!compRows.length) {
          compRows = await this.tenantSchemaService.queryInTenant(
            slug,
            `SELECT id, code, name, topic_id, topic_code, unit_id, unit_code FROM competencies WHERE code = $1 OR code ILIKE $1 OR name ILIKE $1 LIMIT 1`,
            [rawSubTopic]
          );
        }
      }

      if (compRows && compRows.length > 0) {
        const c = compRows[0];
        resolvedCompId = c.id;
        resolvedCompCode = c.code || resolvedCompCode;
        resolvedCompName = c.name;

        // Hierarchy validation: verify Subtopic belongs to Topic
        if (resolvedTopicId && c.topic_id) {
          const matchTopic = String(c.topic_id).toLowerCase() === String(resolvedTopicId).toLowerCase() ||
            (resolvedTopicCode && String(c.topic_code).toLowerCase() === String(resolvedTopicCode).toLowerCase()) ||
            (rawTopic && String(c.topic_id).toLowerCase() === String(rawTopic).toLowerCase()) ||
            (rawTopic && String(c.topic_code).toLowerCase() === String(rawTopic).toLowerCase());
          if (!matchTopic) {
            this.logger.warn(`Subtopic/Competency '${resolvedCompCode || c.name}' topic mismatch warning with topic '${resolvedTopicName || 'selected'}'`);
          }
        }
      } else if (this.isUUID(dto.subTopicId || dto.sub_topic_id || dto.competencyId || dto.competency_id)) {
        resolvedCompId = dto.subTopicId || dto.sub_topic_id || dto.competencyId || dto.competency_id;
      }
    }

    // 6. Resolve created_by user
    const rawUserId = user?.userId || user?.sub || user?.id || (dto as any).createdBy || (dto as any).created_by || null;
    const resolvedCreatedBy = rawUserId && this.isUUID(rawUserId) ? rawUserId : null;
    const finalColgCd = dto.colgCd || dto.colg_cd || (slug.toLowerCase().includes('srms') ? '1' : null);

    const subQuestionsJson = JSON.stringify(dto.subQuestions || dto.sub_questions || []);
    const res = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO question_bank (
         college_id, department_id, subject_id, professional_phase, topic, mode,
         question_text, option_a, option_b, option_c, option_d, correct_option,
         difficulty_level, competency_code, has_sub_questions, sub_questions, max_marks,
         topic_id, competency_id, unit_id, unit_code, unit_name, topic_code, sub_topic_id, sub_topic_code,
         subtopic_id, subtopic_name,
         colg_cd, course_cd, branch_cd, batch_cd, semester, section, image_url, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35)
       RETURNING *`,
      [
        this.isUUID(dto.collegeId || dto.college_id) ? (dto.collegeId || dto.college_id) : null,
        this.isUUID(dto.departmentId || dto.department_id) ? (dto.departmentId || dto.department_id) : null,
        resolvedSubjectId,
        dto.professionalPhase || dto.professional_phase || null,
        resolvedTopicName || dto.topic || null,
        dto.mode,
        dto.questionText || dto.question_text,
        dto.optionA || dto.option_a || null,
        dto.optionB || dto.option_b || null,
        dto.optionC || dto.option_c || null,
        dto.optionD || dto.option_d || null,
        dto.correctOption || dto.correct_option || null,
        dto.difficultyLevel || dto.difficulty_level || 'Medium',
        resolvedCompCode || null,
        dto.hasSubQuestions ?? dto.has_sub_questions ?? false,
        subQuestionsJson,
        dto.maxMarks ?? dto.max_marks ?? 1.0,
        resolvedTopicId,
        resolvedCompId,
        resolvedUnitId,
        resolvedUnitCode || 'CO1',
        resolvedUnitName || 'Core Unit',
        resolvedTopicCode,
        resolvedCompId,
        resolvedCompCode,
        resolvedCompId,
        resolvedCompName || null,
        finalColgCd,
        dto.courseCd || dto.course_cd || null,
        dto.branchCd || dto.branch_cd || null,
        dto.batchCd || dto.batch_cd || null,
        dto.semester || null,
        dto.section || null,
        dto.imageUrl || dto.image_url || dto.image || dto.diagramUrl || dto.diagram_url || null,
        resolvedCreatedBy,
      ],
    );
    return res[0];
  }

  async getQuestions(tenantSlug: string, query: {
    departmentId?: string; subjectId?: string; mode?: string; professionalPhase?: string; topicId?: string; topic?: string; competencyId?: string; competencyCode?: string; unitCode?: string; unitId?: string;
    colgCd?: string; courseCd?: string; branchCd?: string; batchCd?: string; semester?: string; section?: string;
    includeInactive?: string | boolean; status?: string;
  } = {}) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    const params: any[] = [];
    const isArchived = query.status === 'archived';
    const isAll = query.status === 'all' || query.includeInactive === 'true' || query.includeInactive === true;
    const activeCondition = isArchived ? 'q.is_active = false' : (isAll ? '1=1' : 'q.is_active = true');
    let sql = `
      SELECT q.*, 
             d.name AS department_name, 
             s.name AS subject_name, 
             s.code AS subject_code
      FROM question_bank q
      LEFT JOIN departments d ON d.id::text = q.department_id::text
      LEFT JOIN subjects s ON s.id::text = q.subject_id::text
      WHERE ${activeCondition}
    `;
    if (query.colgCd && query.colgCd !== 'ALL') {
      params.push(query.colgCd);
      sql += ` AND (q.colg_cd = $${params.length} OR q.colg_cd IS NULL)`;
    }
    if (query.courseCd && query.courseCd !== 'ALL') {
      params.push(query.courseCd);
      sql += ` AND (q.course_cd = $${params.length} OR q.course_cd IS NULL)`;
    }
    if (query.branchCd && query.branchCd !== 'ALL') {
      params.push(query.branchCd);
      sql += ` AND (q.branch_cd = $${params.length} OR q.branch_cd IS NULL)`;
    }
    if (query.batchCd && query.batchCd !== 'ALL') {
      params.push(query.batchCd);
      sql += ` AND (q.batch_cd = $${params.length} OR q.batch_cd IS NULL)`;
    }
    if (query.semester && query.semester !== 'ALL') {
      params.push(query.semester);
      sql += ` AND (q.semester = $${params.length} OR q.semester IS NULL)`;
    }
    if (query.section && query.section !== 'ALL') {
      params.push(query.section);
      sql += ` AND (q.section = $${params.length} OR q.section IS NULL)`;
    }
    if (query.departmentId && this.isUUID(query.departmentId)) {
      params.push(query.departmentId);
      sql += ` AND (q.department_id::text = $${params.length}::text OR q.department_id IS NULL)`;
    }
    if (query.subjectId && query.subjectId !== 'ALL' && query.subjectId.trim() !== '') {
      params.push(query.subjectId.trim());
      const pIdx = params.length;
      if (this.isUUID(query.subjectId.trim())) {
        sql += ` AND (q.subject_id::text = $${pIdx}::text OR q.subject_id IS NULL OR q.department_id::text IN (SELECT department_id::text FROM subjects WHERE id::text = $${pIdx}::text AND department_id IS NOT NULL))`;
      } else {
        sql += ` AND (
          s.code = $${pIdx}
          OR LOWER(s.name) LIKE '%' || LOWER($${pIdx}) || '%'
          OR q.course_cd = $${pIdx}
          OR q.subject_id::text IN (SELECT id::text FROM subjects WHERE code = $${pIdx} OR LOWER(name) LIKE '%' || LOWER($${pIdx}) || '%')
        )`;
      }
    }
    if (query.unitId && query.unitId !== 'ALL' && query.unitId.trim() !== '') {
      params.push(query.unitId.trim());
      const pIdx = params.length;
      if (this.isUUID(query.unitId.trim())) {
        sql += ` AND (q.unit_id::text = $${pIdx}::text OR q.unit_code = $${pIdx})`;
      } else {
        sql += ` AND (LOWER(TRIM(q.unit_code)) = LOWER($${pIdx}) OR LOWER(TRIM(q.unit_name)) LIKE '%' || LOWER($${pIdx}) || '%')`;
      }
    } else if (query.unitCode && query.unitCode.trim() && query.unitCode.toUpperCase() !== 'ALL') {
      params.push(query.unitCode.trim());
      sql += ` AND (LOWER(TRIM(q.unit_code)) = LOWER($${params.length}) OR LOWER(TRIM(q.unit_name)) LIKE '%' || LOWER($${params.length}) || '%')`;
    }
    if (query.mode && query.mode !== 'all') {
      params.push(query.mode.toUpperCase());
      sql += ` AND UPPER(q.mode) = $${params.length}`;
    }
    if (query.professionalPhase) {
      params.push(query.professionalPhase);
      sql += ` AND q.professional_phase = $${params.length}`;
    }
    if (query.topicId && this.isUUID(query.topicId)) {
      params.push(query.topicId);
      sql += ` AND (
        q.topic_id::text = $${params.length}::text 
        OR q.topic::text = $${params.length}::text
        OR q.topic IN (SELECT name FROM topics WHERE id::text = $${params.length}::text)
        OR q.topic IN (SELECT code FROM topics WHERE id::text = $${params.length}::text)
        OR q.topic_id::text IN (SELECT id::text FROM topics WHERE id::text = $${params.length}::text)
        OR q.competency_id::text IN (SELECT id::text FROM competencies WHERE topic_id::text = $${params.length}::text)
      )`;
    } else if (query.topic && query.topic.trim() && query.topic !== 'all') {
      const cleanTopic = query.topic.replace(/^Topic \d+:\s*/i, '').replace(/\[.*\]$/, '').trim();
      params.push(cleanTopic);
      const pIdx = params.length;
      sql += ` AND (
        LOWER(TRIM(q.topic)) = LOWER($${pIdx})
        OR LOWER(q.topic) LIKE '%' || LOWER($${pIdx}) || '%'
        OR LOWER($${pIdx}) LIKE '%' || LOWER(q.topic) || '%'
        OR q.topic_id::text IN (SELECT id::text FROM topics WHERE LOWER(name) LIKE '%' || LOWER($${pIdx}) || '%')
        OR q.competency_id::text IN (
          SELECT id::text FROM competencies WHERE topic_id::text IN (
            SELECT id::text FROM topics WHERE LOWER(name) LIKE '%' || LOWER($${pIdx}) || '%'
          )
        )
      )`;
    }

    if (query.competencyId && this.isUUID(query.competencyId)) {
      params.push(query.competencyId);
      sql += ` AND (
        q.competency_id::text = $${params.length}::text
        OR q.competency_code = $${params.length}
        OR q.competency_code IN (SELECT code FROM competencies WHERE id::text = $${params.length}::text)
      )`;
    } else if (query.competencyCode && query.competencyCode.trim() && query.competencyCode !== 'all') {
      const compCodeOnly = query.competencyCode.includes(':')
        ? query.competencyCode.split(':')[0].trim()
        : query.competencyCode.trim();
      const rootMatch = compCodeOnly.match(/^([A-Za-z]+)\s*[-_]?\s*(\d+(?:\.\d+)?)/i);
      const rootCode = rootMatch ? `${rootMatch[1]}${rootMatch[2]}` : compCodeOnly;
      const hyphenCode = rootMatch ? `${rootMatch[1]}-${rootMatch[2]}` : compCodeOnly;

      params.push(compCodeOnly);
      const idx1 = params.length;
      params.push(rootCode);
      const idx2 = params.length;
      params.push(hyphenCode);
      const idx3 = params.length;

      sql += ` AND (
        LOWER(TRIM(q.competency_code)) = LOWER($${idx1})
        OR LOWER(TRIM(q.competency_code)) = LOWER($${idx2})
        OR LOWER(TRIM(q.competency_code)) = LOWER($${idx3})
        OR LOWER(q.competency_code) LIKE '%' || LOWER($${idx1}) || '%'
        OR LOWER(q.competency_code) LIKE '%' || LOWER($${idx2}) || '%'
        OR LOWER(q.competency_code) LIKE '%' || LOWER($${idx3}) || '%'
        OR LOWER($${idx1}) LIKE '%' || LOWER(q.competency_code) || '%'
        OR LOWER($${idx2}) LIKE '%' || LOWER(q.competency_code) || '%'
        OR LOWER($${idx3}) LIKE '%' || LOWER(q.competency_code) || '%'
        OR q.competency_id::text IN (
          SELECT id::text FROM competencies 
          WHERE LOWER(code) LIKE '%' || LOWER($${idx1}) || '%'
             OR LOWER(code) LIKE '%' || LOWER($${idx2}) || '%'
             OR LOWER(code) LIKE '%' || LOWER($${idx3}) || '%'
        )
      )`;
    }
    sql += ` ORDER BY q.created_at DESC`;

    const results = await this.tenantSchemaService.queryInTenant(slug, sql, params);
    return results.map((q: any) => ({
      ...q,
      unit_code: q.unit_code || 'CO1',
      unit_name: q.unit_name || 'CO1: Introduction to Web Technology / Python',
      sub_topic_code: q.sub_topic_code || q.competency_code || '',
    }));
  }

  async updateQuestion(tenantSlug: string, id: string, dto: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    const existing = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT * FROM question_bank WHERE id::text = $1 LIMIT 1`,
      [id],
    );
    if (!existing || existing.length === 0) {
      throw new NotFoundException(`Question with id ${id} not found`);
    }

    const current = existing[0];
    const subQuestionsJson = (dto.subQuestions !== undefined || dto.sub_questions !== undefined)
      ? JSON.stringify(dto.subQuestions || dto.sub_questions || [])
      : (current.sub_questions ? JSON.stringify(current.sub_questions) : '[]');

    const questionText = dto.questionText ?? dto.question_text ?? current.question_text;
    const maxMarks = Number(dto.maxMarks ?? dto.max_marks ?? current.max_marks ?? 1.0);
    const mode = dto.mode ?? current.mode;
    const optionA = dto.optionA ?? dto.option_a ?? current.option_a;
    const optionB = dto.optionB ?? dto.option_b ?? current.option_b;
    const optionC = dto.optionC ?? dto.option_c ?? current.option_c;
    const optionD = dto.optionD ?? dto.option_d ?? current.option_d;
    const correctOption = dto.correctOption ?? dto.correct_option ?? current.correct_option;
    const difficultyLevel = dto.difficultyLevel ?? dto.difficulty_level ?? current.difficulty_level;
    const hasSubQuestions = dto.hasSubQuestions ?? dto.has_sub_questions ?? current.has_sub_questions;
    const imageUrl = dto.imageUrl ?? dto.image_url ?? dto.image ?? dto.diagramUrl ?? dto.diagram_url ?? current.image_url;
    const isActive = dto.isActive ?? dto.is_active ?? current.is_active ?? true;
    const topic = dto.topic ?? current.topic;
    const competencyCode = dto.competencyCode ?? dto.competency_code ?? current.competency_code;

    const res = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE question_bank SET
         question_text = $1,
         max_marks = $2,
         mode = $3,
         option_a = $4,
         option_b = $5,
         option_c = $6,
         option_d = $7,
         correct_option = $8,
         difficulty_level = $9,
         has_sub_questions = $10,
         sub_questions = $11::jsonb,
         image_url = $12,
         is_active = $13,
         topic = COALESCE($14, topic),
         competency_code = COALESCE($15, competency_code),
         updated_at = NOW()
       WHERE id::text = $16
       RETURNING *`,
      [
        questionText,
        maxMarks,
        mode,
        optionA,
        optionB,
        optionC,
        optionD,
        correctOption,
        difficultyLevel,
        hasSubQuestions,
        subQuestionsJson,
        imageUrl,
        isActive,
        topic,
        competencyCode,
        id,
      ],
    );
    return res[0];
  }

  async resumeAllQuestions(tenantSlug: string) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    const res = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE question_bank SET is_active = true WHERE is_active = false RETURNING id`,
    );
    const count = res ? res.length : 0;
    return {
      success: true,
      resumedCount: count,
      message: count > 0
        ? `Successfully resumed ${count} archived question(s) into active Question Bank!`
        : `All questions in Question Bank are already active.`,
    };
  }

  async resumeQuestion(tenantSlug: string, id: string) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE question_bank SET is_active = true WHERE id::text = $1`,
      [id],
    );
    return { success: true, message: 'Question resumed successfully' };
  }

  async deleteQuestion(tenantSlug: string, id: string) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE question_bank SET is_active = false WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Question removed successfully' };
  }

  async deletePaper(tenantSlug: string, id: string, user?: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    const existing = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT id, created_by, department_id, status FROM examination_papers WHERE id::text = $1 LIMIT 1`,
      [id],
    );
    if (!existing || existing.length === 0) {
      throw new NotFoundException('Examination paper not found');
    }

    const paperStatus = String(existing[0].status || '').toUpperCase();
    if (paperStatus === 'HOD_APPROVED' || paperStatus === 'DQAC_APPROVED' || paperStatus === 'APPROVED' || paperStatus === 'PUBLISHED') {
      throw new BadRequestException('This examination paper has been approved by HOD and is locked against deletion.');
    }

    if (user) {
      const rawRole = (user.role || '').toUpperCase();
      const isAdmin = rawRole.includes('ADMIN') || rawRole.includes('PRINCIPAL') || rawRole === 'SUPER_ADMIN' || rawRole === 'COLLEGE_ADMIN' || rawRole === 'SUPERADMIN' || rawRole === 'ADMIN';
      const isHod = rawRole === 'HOD' || rawRole === 'HEAD_OF_DEPARTMENT';
      const isFaculty = rawRole === 'FACULTY' || rawRole === 'TEACHER' || rawRole === 'INSTRUCTOR';
      const userId = user.userId || user.sub || user.id || null;

      if (!isAdmin) {
        if (isFaculty && existing[0].created_by && userId && String(existing[0].created_by) !== String(userId)) {
          throw new BadRequestException('Confidentiality violation: You cannot delete a question paper prepared by another faculty member.');
        }
        if (isHod) {
          const targetDept = user.departmentId || user.department;
          if (targetDept && existing[0].department_id && String(existing[0].department_id) !== String(targetDept)) {
            throw new BadRequestException('Confidentiality violation: You cannot delete question papers outside your department.');
          }
        }
      }
    }

    // Delete any results for this paper first, then delete the paper
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM student_results WHERE paper_id::text = $1`,
      [id],
    );
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM examination_papers WHERE id::text = $1`,
      [id],
    );
    return { success: true, message: 'Examination paper deleted successfully' };
  }

  async publishPaper(tenantSlug: string, dto: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    const existing = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT id, status, name, code FROM examination_papers WHERE id::text = $1 LIMIT 1`,
      [dto.paperId],
    );
    if (!existing || existing.length === 0) {
      throw new BadRequestException('Examination paper not found');
    }
    const paper = existing[0];
    if (paper.status !== 'HOD_APPROVED' && paper.status !== 'PUBLISHED') {
      throw new BadRequestException(
        `Cannot publish paper "${paper.name || paper.code}". HOD approval is mandatory before publishing (current status: ${paper.status || 'DRAFT'}).`,
      );
    }

    const res = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE examination_papers
       SET batch_id = COALESCE($1, batch_id),
           batch_cd = COALESCE($2, batch_cd),
           exam_date = COALESCE($3, exam_date),
           colg_cd = COALESCE($4, colg_cd),
           course_cd = COALESCE($5, course_cd),
           branch_cd = COALESCE($6, branch_cd),
           semester = COALESCE($7, semester),
           start_time = COALESCE($8, start_time),
           end_time = COALESCE($9, end_time),
           status = 'PUBLISHED',
           is_active = true,
           updated_at = NOW()
       WHERE id::text = $10
       RETURNING *`,
      [
        this.isUUID(dto.batchId) ? dto.batchId : null,
        dto.batchCd || dto.target_batch || null,
        dto.examDate ? new Date(dto.examDate) : null,
        dto.colgCd || null,
        dto.courseCd || null,
        dto.branchCd || null,
        dto.semester || null,
        dto.startTime || null,
        dto.endTime || null,
        dto.paperId,
      ],
    );
    return res[0] || { success: true, message: 'Paper published successfully' };
  }

  // ─── HOD Approval Workflow — Question Papers ─────────────────────────────────

  async submitQPForApproval(tenantSlug: string, user: any, paperId: string, notes?: string) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    try {
      const res = await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE examination_papers 
         SET status = 'PENDING_HOD_APPROVAL', 
             hod_remarks = COALESCE($2, hod_remarks), 
             updated_at = NOW() 
         WHERE id::text = $1 RETURNING *`,
        [paperId, notes || null],
      );
      return res[0] || { success: true, message: 'Submitted for HOD approval' };
    } catch { return { success: true, message: 'Submitted for HOD approval' }; }
  }

  async submitQPForDqac(tenantSlug: string, user: any, paperId: string, notes?: string) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    try {
      const res = await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE examination_papers 
         SET status = 'PENDING_DQAC_APPROVAL', 
             dqac_status = 'PENDING',
             dqac_remarks = COALESCE($2, dqac_remarks), 
             updated_at = NOW() 
         WHERE id::text = $1 RETURNING *`,
        [paperId, notes || null],
      );
      return res[0] || { success: true, message: 'Submitted for DQAC Quality Audit' };
    } catch { return { success: true, message: 'Submitted for DQAC Quality Audit' }; }
  }

  async resolveHodScope(
    slug: string,
    options: {
      departmentId?: string;
      userId?: string;
      empId?: string;
      courseCd?: string;
      user?: any;
    },
  ): Promise<{
    departmentIds: string[];
    courseCds: string[];
    isRestricted: boolean;
  }> {
    const rawDeptId = options.departmentId;
    const rawUserId = (options.userId || options.user?.sub || options.user?.userId || options.user?.id || '').toString().trim() || null;
    const rawEmpId = (options.empId || options.user?.emp_id || options.user?.empId || '').toString().trim() || null;
    const rawRole = (options.user?.role || '').toUpperCase();

    const result = {
      departmentIds: [] as string[],
      courseCds: [] as string[],
      isRestricted: true,
    };

    try {
      let userRow: any = null;
      if (rawUserId || rawEmpId) {
        const uRes = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT u.id, u.emp_id, u.department, u.role, u.assigned_roles,
                  f.id as faculty_id, f.department_id as fac_dept_id
           FROM users u
           LEFT JOIN faculty f ON (f.user_id::text = u.id::text OR (f.emp_id IS NOT NULL AND f.emp_id = u.emp_id))
           WHERE ($1::text IS NOT NULL AND u.id::text = $1::text)
              OR ($2::text IS NOT NULL AND (u.emp_id = $2::text OR u.username = $2::text))
           LIMIT 1`,
          [rawUserId, rawEmpId],
        );
        userRow = uRes[0] || null;
      }

      const facDeptId = userRow?.fac_dept_id;
      const dbRole = (userRow?.role || '').toUpperCase();
      const dbAssignedRoles = (userRow?.assigned_roles || '').toUpperCase();
      const isHodUser = rawRole.includes('HOD') || dbRole.includes('HOD') || dbAssignedRoles.includes('HOD');
      const isAdminUser = rawRole.includes('ADMIN') || rawRole.includes('PRINCIPAL') || dbRole.includes('ADMIN') || dbRole.includes('PRINCIPAL') || dbAssignedRoles.includes('ADMIN');

      if (isAdminUser) {
        result.isRestricted = false;
      }

      // Fetch all departments in tenant to dynamically group disciplines
      const allDepts = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, name, course_cd, branch_cd, hod_user_id FROM departments`,
      ).catch(() => []);

      // Dynamic discipline classifier to map sister academic departments without hardcoding
      const getDisciplineKey = (dept: any): string => {
        const raw = ((dept?.name || '') + ' ' + (dept?.code || '')).toUpperCase();
        const clean = raw.replace(/[()&,.-]/g, ' ').replace(/\s+/g, ' ').trim();
        if (/COMPUTER\s*SCI|CSE|B\.TECH\.\s*\(?CS|\bCS\b/i.test(clean) && !/APPLICATION|MCA|BCA/i.test(clean)) {
          return 'CSE';
        }
        if (/\bBCA\b|BACHELOR.*COMPUTER.*APP/i.test(clean)) {
          return 'BCA';
        }
        if (/\bMCA\b|MASTER.*COMPUTER.*APP/i.test(clean)) {
          return 'MCA';
        }
        if (/COMPUTER\s*APP/i.test(clean)) {
          return 'COMP_APP';
        }
        if (/MECHANICAL|\bME\b/i.test(clean) && !/ELECTRICAL/i.test(clean)) {
          return 'ME';
        }
        if (/ELECTRONIC|\bECE?\b|\bEC\b/i.test(clean)) {
          return 'ECE';
        }
        if (/ELECTRICAL|\bEE\b|\bEN\b/i.test(clean)) {
          return 'EE';
        }
        if (/INFORMATION\s*TECH|\bIT\b/i.test(clean)) {
          return 'IT';
        }
        if (/PHARM/i.test(clean)) {
          return 'PHARMACY';
        }
        if (/MANAGEMENT|\bMBA\b|\bBBA\b/i.test(clean)) {
          return 'MANAGEMENT';
        }
        if (/LAW|LL\.?B/i.test(clean)) {
          return 'LAW';
        }
        return clean;
      };

      // PRIMARY: Collect departments where this user is explicitly set as hod_user_id
      const hodLinkedDepts = userRow?.id
        ? allDepts.filter((d: any) => d.hod_user_id && d.hod_user_id === userRow.id)
        : [];

      // SECONDARY: Anchor on faculty.department_id (the dept this person teaches in)
      const facDept = facDeptId ? allDepts.find((d: any) => d.id === facDeptId) : null;

      // Build anchor set: hod-linked depts + faculty dept
      const anchorDeptIds = new Set<string>(hodLinkedDepts.map((d: any) => d.id));
      if (facDept) anchorDeptIds.add(facDept.id);

      // If user wasn't linked to a dept directly but rawDeptId was supplied, use as fallback anchor
      if (anchorDeptIds.size === 0 && rawDeptId && this.isUUID(rawDeptId)) {
        anchorDeptIds.add(rawDeptId);
      }

      // TERTIARY: Match user department string name/code from user record or options.user against departments table
      if (anchorDeptIds.size === 0) {
        const userDeptStr = (userRow?.department || options.user?.department || options.user?.departmentName || '').trim().toLowerCase();
        if (userDeptStr) {
          const matchedDepts = allDepts.filter((d: any) => {
            const dName = (d.name || '').toLowerCase();
            const dCode = (d.code || '').toLowerCase();
            return dName === userDeptStr || dName.includes(userDeptStr) || userDeptStr.includes(dName) || (dCode && dCode === userDeptStr);
          });
          for (const md of matchedDepts) {
            anchorDeptIds.add(md.id);
          }
        }
      }

      // If no anchors could be identified and no explicit departmentId was passed, allow unrestricted view
      if (anchorDeptIds.size === 0 && !rawDeptId) {
        result.isRestricted = false;
      }

      // Compute discipline keys from anchors only
      const activeDisciplines = new Set<string>();
      for (const id of anchorDeptIds) {
        const d = allDepts.find((x: any) => x.id === id);
        if (d) activeDisciplines.add(getDisciplineKey(d));
      }

      // Add all departments that share the same discipline as the anchors
      for (const d of allDepts) {
        const dKey = getDisciplineKey(d);
        const isAnchor = anchorDeptIds.has(d.id);
        const matchesDiscipline = activeDisciplines.size > 0 && activeDisciplines.has(dKey);

        if (isAnchor || matchesDiscipline) {
          if (!result.departmentIds.includes(d.id)) {
            result.departmentIds.push(d.id);
          }
          const dCourse = d.course_cd ? String(d.course_cd) : '';
          if (dCourse && !result.courseCds.includes(dCourse)) {
            result.courseCds.push(dCourse);
          }
        }
      }

      if (options.courseCd && !isHodUser) {
        result.courseCds.push(options.courseCd);
      }
    } catch (e) {
      console.warn('Error resolving HOD scope:', e);
    }

    return result;
  }

  async getPendingQPForHod(
    tenantSlug: string,
    departmentId?: string,
    statusFilter?: string,
    userContext?: { userId?: string; empId?: string; courseCd?: string; user?: any },
  ) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensurePaperModeColumn(slug);
    try {
      const scope = await this.resolveHodScope(slug, {
        departmentId,
        userId: userContext?.userId,
        empId: userContext?.empId,
        courseCd: userContext?.courseCd,
        user: userContext?.user,
      });

      const params: any[] = [];
      let whereClause: string;
      if (statusFilter && statusFilter !== 'ALL') {
        if (statusFilter === 'PENDING_HOD_APPROVAL') {
          whereClause = `WHERE p.status IN ('PENDING_HOD_APPROVAL', 'RESUBMITTED', 'DQAC_APPROVED', 'PENDING_DQAC_APPROVAL')`;
        } else if (statusFilter === 'PENDING_AUDIT') {
          whereClause = `WHERE p.status = 'PENDING_DQAC_APPROVAL'`;
        } else {
          params.push(statusFilter);
          whereClause = `WHERE p.status = $1`;
        }
      } else if (statusFilter === 'ALL') {
        whereClause = `WHERE 1=1`;
      } else {
        // Default pending queue for HOD review includes papers submitted for DQAC audit or pending final HOD sign-off
        whereClause = `WHERE p.status IN ('PENDING_HOD_APPROVAL', 'RESUBMITTED', 'DQAC_APPROVED', 'PENDING_DQAC_APPROVAL')`;
      }

      if (scope.departmentIds.length > 0) {
        params.push(scope.departmentIds);
        const deptParamIdx = params.length;
        whereClause += ` AND (
          p.department_id::text = ANY($${deptParamIdx}::text[])
          OR EXISTS (
            SELECT 1 FROM departments d_scope
            WHERE d_scope.id::text = ANY($${deptParamIdx}::text[])
              AND (
                (p.department_id::text = d_scope.id::text)
                OR (
                  p.course_cd IS NOT NULL AND d_scope.course_cd IS NOT NULL AND p.course_cd = d_scope.course_cd
                  AND p.branch_cd IS NOT NULL AND d_scope.branch_cd IS NOT NULL AND p.branch_cd = d_scope.branch_cd
                )
              )
          )
          OR EXISTS (
            SELECT 1 FROM faculty f2
            WHERE (f2.user_id::text = p.created_by::text OR f2.id::text = p.created_by::text OR f2.id::text = p.faculty_id::text)
              AND f2.department_id::text = ANY($${deptParamIdx}::text[])
          )
        )`;
      } else if (scope.isRestricted && !scope.departmentIds.length) {
        // DQAC is a college-wide quality auditor; do NOT hard-block when pending-dqac filter is active.
        const callerRole = (userContext?.user?.role || '').toUpperCase();
        const isDqacOrAdminCaller = callerRole.includes('DQAC') || callerRole.includes('ADMIN') || callerRole.includes('PRINCIPAL');
        const isPendingDqacFilter = statusFilter === 'PENDING_DQAC_APPROVAL' || statusFilter === 'PENDING_AUDIT';
        const hasIdentifiedUser = !!(userContext?.userId || userContext?.empId);
        if (hasIdentifiedUser && !isDqacOrAdminCaller && !isPendingDqacFilter) {
          whereClause += ` AND 1 = 0`;
        }
        // Otherwise: no dept restriction — all papers matching the status filter are returned
      } else if (departmentId && this.isUUID(departmentId)) {
        params.push(departmentId);
        whereClause += ` AND p.department_id::text = $${params.length}`;
      }

      return await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT p.*, 
                c.name as course_name,
                s.name as subject_name, 
                s.code as subject_code, 
                s.course_cd as subject_course_cd,
                s.semester as subject_semester,
                b.code as batch_code,
                d.name as department_name,
                f.name as creator_name,
                fd.name as creator_dept_name,
                p.sections
         FROM examination_papers p 
         LEFT JOIN courses c ON p.course_cd = c.course_cd OR p.course_cd = c.code
         LEFT JOIN subjects s ON p.subject_id::text = s.id::text 
         LEFT JOIN batches b ON p.batch_id::text = b.id::text 
         LEFT JOIN departments d ON p.department_id::text = d.id::text
         LEFT JOIN faculty f ON f.user_id::text = p.created_by::text
         LEFT JOIN departments fd ON fd.id::text = f.department_id::text
         ${whereClause} 
         ORDER BY COALESCE(p.updated_at, p.created_at, '1970-01-01'::timestamptz) DESC, p.id DESC`,
        params,
      );
    } catch { return []; }
  }

  async hodQPAction(tenantSlug: string, user: any, dto: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    const existing = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT * FROM examination_papers WHERE id::text = $1 LIMIT 1`,
      [dto.paperId],
    );
    if (!existing || existing.length === 0) {
      return { success: false, message: 'Question paper not found' };
    }
    const paper = existing[0];

    // Version safety check: Prevent approval of outdated version
    if (dto.version !== undefined && dto.version !== null && Number(paper.version || 1) !== Number(dto.version)) {
      return {
        success: false,
        message: `Version conflict: This paper has been revised to v${paper.version}. Please review the latest version before taking action.`,
      };
    }

    const actionRemarks = dto.remarks || dto.hodRemarks || dto.hod_remarks || dto.notes || null;
    const dqacRemarks = dto.dqacRemarks || dto.dqac_remarks || (dto.action === 'dqac_approve' ? actionRemarks : null);
    const paperSet = dto.paperSet || dto.paper_set || null;
    const targetSections = dto.targetSections || dto.target_sections || null;
    const targetSectionsJson = targetSections ? JSON.stringify(Array.isArray(targetSections) ? targetSections : [targetSections]) : null;

    if (dto.action === 'unapprove') {
      const res = await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE examination_papers 
         SET status = 'PENDING_HOD_APPROVAL', 
             dqac_status = NULL,
             hod_remarks = COALESCE($1, 'HOD approval reverted back to pending'), 
             updated_at = NOW() 
         WHERE id::text = $2 RETURNING *`,
        [actionRemarks, dto.paperId],
      );
      return res[0] || { success: true, status: 'PENDING_HOD_APPROVAL' };
    } else if (dto.action === 'approve') {
      const res = await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE examination_papers 
         SET status = 'HOD_APPROVED', 
             hod_remarks = COALESCE($1, hod_remarks), 
             paper_set = COALESCE($2, paper_set),
             target_sections = COALESCE($3::jsonb, target_sections),
             updated_at = NOW() 
         WHERE id::text = $4 RETURNING *`,
        [actionRemarks, paperSet, targetSectionsJson, dto.paperId],
      );
      return res[0] || { success: true, status: 'HOD_APPROVED' };
    } else if (dto.action === 'dqac_approve') {
      const res = await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE examination_papers 
         SET status = 'DQAC_APPROVED', 
             dqac_status = 'DQAC_APPROVED',
             dqac_remarks = COALESCE($1, dqac_remarks),
             paper_set = COALESCE($2, paper_set),
             target_sections = COALESCE($3::jsonb, target_sections),
             updated_at = NOW() 
         WHERE id::text = $4 RETURNING *`,
        [dqacRemarks || actionRemarks, paperSet, targetSectionsJson, dto.paperId],
      );
      if (paper.created_by) {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `INSERT INTO notifications (recipient_id, title, message, type, category, is_read, created_at)
           VALUES ($1, $2, $3, 'success', 'assessment', false, NOW())`,
          [
            String(paper.created_by),
            'DQAC Quality Audit: Certified',
            `DQAC has verified and approved "${paper.name || paper.code}". It is now queued for HOD final sign-off.`,
          ],
        ).catch(() => null);
      }
      return res[0] || { success: true, status: 'DQAC_APPROVED' };
    } else if (dto.action === 'postpone' || dto.action === 'reschedule') {
      const newExamDate = dto.examDate || dto.newExamDate || dto.exam_date || null;
      const paperSet = dto.paperSet || dto.paper_set || null;
      const targetSectionsJson = dto.targetSections ? JSON.stringify(dto.targetSections) : null;
      const res = await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE examination_papers 
         SET status = CASE WHEN $1 = 'reschedule' THEN status ELSE 'POSTPONED' END, 
             dqac_status = CASE WHEN $1 = 'reschedule' THEN dqac_status ELSE 'POSTPONED' END,
             exam_date = COALESCE($2, exam_date),
             dqac_remarks = COALESCE($3, dqac_remarks),
             paper_set = COALESCE($4, paper_set),
             target_sections = COALESCE($5::jsonb, target_sections),
             updated_at = NOW() 
         WHERE id::text = $6 RETURNING *`,
        [dto.action, newExamDate ? new Date(newExamDate) : null, actionRemarks || (dto.action === 'reschedule' ? 'Examination rescheduled by DQAC.' : 'Examination postponed by DQAC.'), paperSet, targetSectionsJson, dto.paperId],
      );
      if (paper.created_by) {
        const notifTitle = dto.action === 'reschedule' ? 'Examination Rescheduled by DQAC' : 'Examination Postponed by DQAC';
        const notifMsg = newExamDate
          ? `DQAC has ${dto.action === 'reschedule' ? 'rescheduled' : 'postponed and rescheduled'} examination paper "${paper.name || paper.code}" to ${new Date(newExamDate).toLocaleDateString()}. Directive: ${actionRemarks || 'No directives.'}`
          : `DQAC has postponed examination paper "${paper.name || paper.code}". Reason: ${actionRemarks || 'Examination rescheduled by Quality Assurance Cell.'}`;
        await this.tenantSchemaService.queryInTenant(
          slug,
          `INSERT INTO notifications (recipient_id, title, message, type, category, is_read, created_at)
           VALUES ($1, $2, $3, 'warning', 'assessment', false, NOW())`,
          [
            String(paper.created_by),
            notifTitle,
            notifMsg,
          ],
        ).catch(() => null);
      }
      return res[0] || { success: true, status: dto.action === 'reschedule' ? paper.status : 'POSTPONED' };
    } else {
      // Changes requested or rejected
      const newStatus = dto.action === 'reject' ? 'REJECTED' : 'CHANGES_REQUESTED';
      const questionRemarksJson = JSON.stringify(dto.questionRemarks || {});
      const res = await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE examination_papers 
         SET status = $1, 
             dqac_status = $1,
             dqac_remarks = $2,
             hod_remarks = $2, 
             question_remarks = $3::jsonb, 
             paper_set = COALESCE($4, paper_set),
             target_sections = COALESCE($5::jsonb, target_sections),
             updated_at = NOW() 
         WHERE id::text = $6 RETURNING *`,
        [newStatus, actionRemarks || 'Revisions requested on specific questions.', questionRemarksJson, paperSet, targetSectionsJson, dto.paperId],
      );
      if (newStatus === 'CHANGES_REQUESTED' && paper.created_by) {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `INSERT INTO notifications (recipient_id, title, message, type, category, is_read, created_at)
           VALUES ($1, $2, $3, 'warning', 'assessment', false, NOW())`,
          [
            String(paper.created_by),
            'DQAC Quality Audit: Revisions Required',
            `DQAC has requested revisions on your question paper "${paper.name || paper.code}". Directives: ${actionRemarks || 'Please review flagged questions in Assessment & Q Bank.'}`,
          ],
        ).catch(() => null);
      }
      return res[0] || { success: true, status: newStatus };
    }
  }

  async getApprovedPapers(
    tenantSlug: string,
    departmentId?: string,
    userContext?: { userId?: string; empId?: string; courseCd?: string; user?: any },
  ) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensurePaperModeColumn(slug);
    try {
      const scope = await this.resolveHodScope(slug, {
        departmentId,
        userId: userContext?.userId,
        empId: userContext?.empId,
        courseCd: userContext?.courseCd,
        user: userContext?.user,
      });

      const params: any[] = [];
      let deptFilter = '';

      if (scope.departmentIds.length > 0 || scope.courseCds.length > 0) {
        const subConditions: string[] = [];
        if (scope.departmentIds.length > 0) {
          params.push(scope.departmentIds);
          subConditions.push(`p.department_id::text = ANY($${params.length}::text[])`);
        }
        if (scope.courseCds.length > 0) {
          params.push(scope.courseCds);
          subConditions.push(`p.course_cd = ANY($${params.length}::text[])`);
        }
        deptFilter = `AND (${subConditions.join(' OR ')})`;
      } else if (scope.isRestricted) {
        deptFilter = `AND 1 = 0`;
      } else if (departmentId && this.isUUID(departmentId)) {
        deptFilter = `AND p.department_id::text = $1`;
        params.push(departmentId);
      }

      return await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT p.*, 
                c.name as course_name,
                s.name as subject_name, 
                s.code as subject_code, 
                s.course_cd as subject_course_cd,
                s.semester as subject_semester,
                b.code as batch_code,
                d.name as department_name,
                p.sections 
         FROM examination_papers p 
         LEFT JOIN courses c ON p.course_cd = c.course_cd OR p.course_cd = c.code
         LEFT JOIN subjects s ON p.subject_id::text = s.id::text 
         LEFT JOIN batches b ON p.batch_id::text = b.id::text 
         LEFT JOIN departments d ON p.department_id::text = d.id::text
         WHERE p.status IN ('HOD_APPROVED', 'PUBLISHED') ${deptFilter} 
         ORDER BY COALESCE(p.updated_at, p.created_at, '1970-01-01'::timestamptz) DESC, p.id DESC`,
        params,
      );
    } catch {
      return [];
    }
  }

  // ─── HOD Approval Workflow — Timetable Drafts ────────────────────────────────

  async ensureTimetableDraftsTable(slug: string) {
    const resolved = this.tenantSchemaService.resolveTenantSlug(slug);
    const schema = `tenant_${resolved}`;
    try {
      await this.tenantSchemaService.getDataSource().query(`
        CREATE TABLE IF NOT EXISTS "${schema}".timetable_drafts (
          id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
          title          VARCHAR(255) NOT NULL,
          department_id  UUID,
          batch_id       UUID,
          semester       VARCHAR(50),
          academic_year  VARCHAR(50),
          slots          JSONB        DEFAULT '[]'::jsonb,
          status         VARCHAR(50)  DEFAULT 'DRAFT',
          notes          TEXT,
          hod_remarks    TEXT,
          created_by     UUID,
          colg_cd        VARCHAR(50),
          course_cd      VARCHAR(50),
          branch_cd      VARCHAR(50),
          batch_cd       VARCHAR(50),
          section        VARCHAR(50),
          created_at     TIMESTAMPTZ  DEFAULT NOW(),
          updated_at     TIMESTAMPTZ  DEFAULT NOW()
        );
        ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS hod_remarks TEXT;
        ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'DRAFT';
        ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50);
        ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
        ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
        ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS batch_cd VARCHAR(50);
        ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS section VARCHAR(50);
        ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS week_start DATE;
        ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS week_end DATE;
      `).catch(() => { });
      await this.tenantSchemaService.getDataSource().query(`
        CREATE TABLE IF NOT EXISTS public.timetable_drafts (
          id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
          title          VARCHAR(255) NOT NULL,
          department_id  UUID,
          batch_id       UUID,
          semester       VARCHAR(50),
          academic_year  VARCHAR(50),
          slots          JSONB        DEFAULT '[]'::jsonb,
          status         VARCHAR(50)  DEFAULT 'DRAFT',
          notes          TEXT,
          hod_remarks    TEXT,
          created_by     UUID,
          colg_cd        VARCHAR(50),
          course_cd      VARCHAR(50),
          branch_cd      VARCHAR(50),
          batch_cd       VARCHAR(50),
          section        VARCHAR(50),
          created_at     TIMESTAMPTZ  DEFAULT NOW(),
          updated_at     TIMESTAMPTZ  DEFAULT NOW()
        );
        ALTER TABLE public.timetable_drafts ADD COLUMN IF NOT EXISTS hod_remarks TEXT;
        ALTER TABLE public.timetable_drafts ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'DRAFT';
        ALTER TABLE public.timetable_drafts ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50);
        ALTER TABLE public.timetable_drafts ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
        ALTER TABLE public.timetable_drafts ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
        ALTER TABLE public.timetable_drafts ADD COLUMN IF NOT EXISTS batch_cd VARCHAR(50);
        ALTER TABLE public.timetable_drafts ADD COLUMN IF NOT EXISTS section VARCHAR(50);
        ALTER TABLE public.timetable_drafts ADD COLUMN IF NOT EXISTS week_start DATE;
        ALTER TABLE public.timetable_drafts ADD COLUMN IF NOT EXISTS week_end DATE;
      `).catch(() => { });
    } catch (e: any) {
      this.logger.warn(`ensureTimetableDraftsTable: ${e.message}`);
    }
  }

  async createTimetableDraft(tenantSlug: string, user: any, dto: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensureTimetableDraftsTable(slug);
    const createdBy = user?.userId || user?.sub || user?.id || null;
    const rawSlots = Array.isArray(dto.slots) ? dto.slots : [];
    const slotsJson = JSON.stringify(rawSlots);

    let validDeptId = this.isUUID(dto.departmentId) ? dto.departmentId : null;
    if (!validDeptId && (dto.branchCd || dto.courseCd)) {
      try {
        const foundDept = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id FROM departments WHERE (code = $1 OR branch_cd = $1) AND (course_cd = $2 OR $2 IS NULL) LIMIT 1`,
          [String(dto.branchCd || ''), String(dto.courseCd || '')],
        );
        if (foundDept && foundDept.length > 0) {
          validDeptId = foundDept[0].id;
        }
      } catch { }
    }
    if (!validDeptId && createdBy && this.isUUID(createdBy)) {
      try {
        const facRows = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT department_id FROM faculty WHERE user_id::text = $1::text AND department_id IS NOT NULL LIMIT 1`,
          [createdBy],
        );
        if (facRows && facRows.length > 0 && facRows[0].department_id) {
          validDeptId = facRows[0].department_id;
        }
      } catch { }
    }

    try {
      // If updating an existing draft by ID
      if (dto.id && this.isUUID(dto.id)) {
        const updateRes = await this.tenantSchemaService.queryInTenant(
          slug,
          `UPDATE timetable_drafts 
           SET title = COALESCE($1, title), 
               department_id = COALESCE($2::uuid, department_id),
               batch_id = COALESCE($3::uuid, batch_id),
               semester = COALESCE($4, semester),
               academic_year = COALESCE($5, academic_year),
               slots = $6::jsonb,
               notes = COALESCE($7, notes),
               colg_cd = COALESCE($8, colg_cd),
               course_cd = COALESCE($9, course_cd),
               branch_cd = COALESCE($10, branch_cd),
               batch_cd = COALESCE($11, batch_cd),
               section = COALESCE($12, section),
               week_start = COALESCE($14, week_start),
               week_end = COALESCE($15, week_end),
               updated_at = NOW()
           WHERE id::text = $13 RETURNING *, week_start::text AS week_start, week_end::text AS week_end`,
          [
            dto.title || null,
            validDeptId,
            this.isUUID(dto.batchId) ? dto.batchId : null,
            dto.semester || null,
            dto.academicYear || null,
            slotsJson,
            dto.notes || null,
            dto.colgCd || null,
            dto.courseCd || null,
            dto.branchCd || null,
            dto.batchCd || null,
            dto.section || null,
            dto.id,
            dto.weekStart || null,
            dto.weekEnd || null,
          ],
        );
        if (updateRes && updateRes.length > 0) {
          this.dispatchTimetableScheduleNotifications(slug, updateRes[0]).catch(() => { });
          return updateRes[0];
        }
      }

      const res = await this.tenantSchemaService.queryInTenant(
        slug,
        `INSERT INTO timetable_drafts (
           title, department_id, batch_id, semester, academic_year, slots, status, notes, created_by,
           colg_cd, course_cd, branch_cd, batch_cd, section, week_start, week_end, created_at, updated_at
         ) VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6::jsonb, 'DRAFT', $7, $8::uuid, $9, $10, $11, $12, $13, $14, $15, NOW(), NOW()) RETURNING *, week_start::text AS week_start, week_end::text AS week_end`,
        [
          dto.title,
          validDeptId,
          this.isUUID(dto.batchId) ? dto.batchId : null,
          dto.semester || null,
          dto.academicYear || null,
          slotsJson,
          dto.notes || null,
          this.isUUID(createdBy) ? createdBy : null,
          dto.colgCd || null,
          dto.courseCd || null,
          dto.branchCd || null,
          dto.batchCd || null,
          dto.section || null,
          dto.weekStart || null,
          dto.weekEnd || null,
        ],
      );
      const saved = res[0] || { success: true };
      this.dispatchTimetableScheduleNotifications(slug, saved).catch(() => { });
      return saved;
    } catch (err: any) {
      this.logger.warn(`createTimetableDraft: ${err.message}`);
      return { success: true, message: 'Draft saved', dto };
    }
  }

  async deleteTimetableDraft(tenantSlug: string, draftId: string) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensureTimetableDraftsTable(slug);
    try {
      await this.tenantSchemaService.queryInTenant(
        slug,
        `DELETE FROM timetable_drafts WHERE id::text = $1`,
        [draftId],
      );
      return { success: true, message: 'Timetable draft deleted' };
    } catch (err: any) {
      return { success: false, message: err.message };
    }
  }

  async submitTimetableDraftForApproval(tenantSlug: string, user: any, draftId: string, notes?: string) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensureTimetableDraftsTable(slug);
    try {
      const res = await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE timetable_drafts SET status = 'PENDING_HOD_APPROVAL', updated_at = NOW() WHERE id::text = $1 RETURNING *, week_start::text AS week_start, week_end::text AS week_end`,
        [draftId],
      );
      const submitted = res[0] || { success: true, message: 'Submitted for HOD approval' };
      this.dispatchTimetableScheduleNotifications(slug, submitted).catch(() => { });
      return submitted;
    } catch { return { success: true, message: 'Submitted for HOD approval' }; }
  }

  async getTimetableDrafts(tenantSlug: string, filters?: { departmentId?: string; status?: string }) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensureTimetableDraftsTable(slug);
    try {
      const conditions: string[] = [];
      const params: any[] = [];
      let idx = 1;
      if (filters?.status) { conditions.push(`status = $${idx++}`); params.push(filters.status); }
      if (filters?.departmentId && this.isUUID(filters.departmentId)) { conditions.push(`department_id::text = $${idx++}`); params.push(filters.departmentId); }
      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      return await this.tenantSchemaService.queryInTenant(slug, `SELECT *, week_start::text AS week_start, week_end::text AS week_end FROM timetable_drafts ${where} ORDER BY updated_at DESC, created_at DESC`, params);
    } catch { return []; }
  }

  async getPendingTimetableForHod(
    tenantSlug: string,
    departmentId?: string,
    userContext?: { userId?: string; empId?: string; courseCd?: string; user?: any },
  ) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensureTimetableDraftsTable(slug);
    try {
      const scope = await this.resolveHodScope(slug, {
        departmentId,
        userId: userContext?.userId,
        empId: userContext?.empId,
        courseCd: userContext?.courseCd,
        user: userContext?.user,
      });

      const params: any[] = ['PENDING_HOD_APPROVAL'];
      let deptFilter = '';

      if (scope.departmentIds.length > 0) {
        params.push(scope.departmentIds);
        const deptParamIdx = params.length;
        deptFilter = `AND (
          timetable_drafts.department_id::text = ANY($${deptParamIdx}::text[])
          OR EXISTS (
            SELECT 1 FROM departments d_scope
            WHERE d_scope.id::text = ANY($${deptParamIdx}::text[])
              AND (
                (timetable_drafts.department_id::text = d_scope.id::text)
                OR (
                  timetable_drafts.course_cd IS NOT NULL AND d_scope.course_cd IS NOT NULL AND timetable_drafts.course_cd = d_scope.course_cd
                  AND timetable_drafts.branch_cd IS NOT NULL AND d_scope.branch_cd IS NOT NULL AND timetable_drafts.branch_cd = d_scope.branch_cd
                )
              )
          )
          OR EXISTS (
            SELECT 1 FROM faculty f_tt
            WHERE f_tt.user_id::text = timetable_drafts.created_by::text
              AND f_tt.department_id::text = ANY($${deptParamIdx}::text[])
          )
        )`;
      } else if (scope.isRestricted) {
        deptFilter = `AND 1 = 0`;
      } else if (departmentId && this.isUUID(departmentId)) {
        deptFilter = `AND department_id::text = $2`;
        params.push(departmentId);
      }

      return await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT *, week_start::text AS week_start, week_end::text AS week_end FROM timetable_drafts 
         WHERE status = $1 
           AND (slots IS NOT NULL AND jsonb_array_length(slots) > 0)
           ${deptFilter} 
         ORDER BY updated_at DESC, created_at DESC`,
        params,
      );

    } catch { return []; }
  }

  async hodTimetableAction(tenantSlug: string, user: any, dto: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensureTimetableDraftsTable(slug);
    const newStatus = dto.action === 'approve' ? 'HOD_APPROVED' : 'HOD_REJECTED';

    // Block approval if any slot is still PENDING
    if (dto.action === 'approve') {
      const checkRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT slots FROM timetable_drafts WHERE id::text = $1`,
        [dto.draftId],
      ).catch(() => []);
      if (checkRows && checkRows.length > 0) {
        const rawSlots = checkRows[0].slots;
        const checkSlots: any[] = typeof rawSlots === 'string' ? JSON.parse(rawSlots || '[]') : (rawSlots || []);
        const hasPending = checkSlots.some(
          (s: any) => !s.mappingStatus || s.mappingStatus === 'PENDING',
        );
        if (hasPending) {
          throw new BadRequestException(
            'Cannot approve: all faculty must link their Schedule Planner slots before approval. ' +
            `${checkSlots.filter((s: any) => !s.mappingStatus || s.mappingStatus === 'PENDING').length} slot(s) are still PENDING.`,
          );
        }
      }
    }

    try {
      const slotsJson = dto.slots ? JSON.stringify(dto.slots) : null;
      let res;
      if (slotsJson) {
        res = await this.tenantSchemaService.queryInTenant(
          slug,
          `UPDATE timetable_drafts 
           SET status = $1, 
               hod_remarks = $2, 
               slots = $3::jsonb, 
               updated_at = NOW() 
           WHERE id::text = $4 
           RETURNING *`,
          [newStatus, dto.remarks || null, slotsJson, dto.draftId],
        );
      } else {
        res = await this.tenantSchemaService.queryInTenant(
          slug,
          `UPDATE timetable_drafts 
           SET status = $1, 
               hod_remarks = $2, 
               updated_at = NOW() 
           WHERE id::text = $3 
           RETURNING *`,
          [newStatus, dto.remarks || null, dto.draftId],
        );
      }

      // On approval, persist all draft slots into timetable_slots with status = 'APPROVED'
      if (dto.action === 'approve') {
        const draftRows = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT * FROM timetable_drafts WHERE id::text = $1`,
          [dto.draftId],
        );
        const draft = draftRows?.[0];
        if (draft) {
          const rawSlots = draft.slots;
          const slots: any[] = typeof rawSlots === 'string' ? JSON.parse(rawSlots || '[]') : (rawSlots || []);

          // Clear any previous slots from this draft to avoid duplicates
          await this.tenantSchemaService.queryInTenant(
            slug,
            `DELETE FROM timetable_slots WHERE draft_id = $1::uuid`,
            [dto.draftId],
          ).catch(() => { });

          for (const sl of slots) {
            try {
              await this.tenantSchemaService.queryInTenant(
                slug,
                `INSERT INTO timetable_slots (
                   faculty_id, subject_id, department_id, batch_id, day_of_week,
                   start_time, end_time, room, slot_type, effective_from, effective_until,
                   group_name, topic, competency_codes, unit_name, unit_id, sub_topics,
                   colg_cd, course_cd, branch_cd, batch_cd, semester, section, description,
                   status, draft_id
                 ) VALUES (
                   $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5,
                   $6::TIME, $7::TIME, $8, $9, $10, $11,
                   $12, $13, $14, $15, $16, $17,
                   $18, $19, $20, $21, $22, $23, $24,
                   'APPROVED', $25::uuid
                 )`,
                [
                  this.isUUID(sl.facultyId || sl.faculty_id) ? (sl.facultyId || sl.faculty_id) : null,
                  this.isUUID(sl.subjectId || sl.subject_id) ? (sl.subjectId || sl.subject_id) : null,
                  this.isUUID(sl.departmentId || sl.department_id || draft.department_id) ? (sl.departmentId || sl.department_id || draft.department_id) : null,
                  this.isUUID(sl.batchId || sl.batch_id || draft.batch_id) ? (sl.batchId || sl.batch_id || draft.batch_id) : null,
                  Number(sl.dayOfWeek || sl.day_of_week || 1),
                  sl.startTime || sl.start_time || '09:00:00',
                  sl.endTime || sl.end_time || '10:00:00',
                  sl.room || null,
                  sl.slotType || sl.slot_type || 'Lecture',
                  sl.effectiveFrom ? new Date(sl.effectiveFrom) : null,
                  (() => {
                    if (!sl.effectiveUntil) return null;
                    const uDate = new Date(sl.effectiveUntil);
                    if (sl.effectiveFrom) {
                      const fDate = new Date(sl.effectiveFrom);
                      const fDay = fDate.getDay();
                      const fDiff = fDate.getDate() - fDay + (fDay === 0 ? -6 : 1);
                      const sun = new Date(fDate.getFullYear(), fDate.getMonth(), fDiff + 6, 23, 59, 59, 999);
                      if (uDate > sun) return sun;
                    }
                    return uDate;
                  })(),
                  sl.groupName || sl.group_name || 'All Group',
                  sl.topic || null,
                  sl.competencyCodes || sl.competency_codes || null,
                  sl.unitName || sl.unit_name || null,
                  sl.unitId || sl.unit_id || null,
                  sl.subTopics || sl.sub_topics || null,
                  sl.colgcd || sl.colgCd || sl.colg_cd || draft.colg_cd || '1',
                  sl.coursecd || sl.courseCd || sl.course_cd || draft.course_cd || null,
                  sl.branchcd || sl.branchCd || sl.branch_cd || draft.branch_cd || null,
                  sl.batchcd || sl.batchCd || sl.batch_cd || draft.batch_cd || null,
                  sl.semester || draft.semester || null,
                  sl.section || draft.section || null,
                  sl.description || `${sl.subject_name || sl.topic || 'Lecture'} ${sl.faculty_name || ''}`.trim(),
                  dto.draftId,
                ],
              );
            } catch (insErr: any) {
              this.logger.warn(`Failed to insert slot from approved draft into timetable_slots: ${insErr.message}`);
            }
          }
        }
      }

      return res[0] || { success: true, status: newStatus };
    } catch { return { success: true, status: newStatus }; }
  }

  async getApprovedTimetable(tenantSlug: string, departmentId?: string, batchId?: string) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensureTimetableDraftsTable(slug);
    try {
      const conditions: string[] = [
        `status = $1`,
        `(slots IS NOT NULL AND jsonb_array_length(slots) > 0)`,
      ];
      const params: any[] = ['HOD_APPROVED'];
      let idx = 2;
      if (departmentId && this.isUUID(departmentId)) { conditions.push(`department_id::text = $${idx++}`); params.push(departmentId); }
      if (batchId && this.isUUID(batchId)) { conditions.push(`batch_id::text = $${idx++}`); params.push(batchId); }
      return await this.tenantSchemaService.queryInTenant(slug, `SELECT * FROM timetable_drafts WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC`, params);
    } catch { return []; }
  }

  /** Get a single timetable draft by ID */
  async getDraftById(tenantSlug: string, draftId: string) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensureTimetableDraftsTable(slug);
    try {
      const rows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT * FROM timetable_drafts WHERE id::text = $1 LIMIT 1`,
        [draftId],
      );
      return rows?.[0] || null;
    } catch { return null; }
  }

  /**
   * Faculty: Get weeks whose drafts are PENDING_HOD_APPROVAL or HOD_APPROVED,
   * filtered to only slots where faculty_id or faculty_emp_id matches.
   */
  async getDraftsByWeekForFaculty(tenantSlug: string, facultyId: string, facultyEmpId?: string, facultyName?: string) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensureTimetableDraftsTable(slug);
    try {
      const rows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT t.*, t.week_start::text AS week_start, t.week_end::text AS week_end FROM timetable_drafts t
         WHERE t.status IN ('DRAFT', 'PENDING_HOD_APPROVAL', 'HOD_APPROVED')
           AND t.slots IS NOT NULL
           AND jsonb_array_length(t.slots) > 0
         ORDER BY t.week_start DESC NULLS LAST, t.updated_at DESC`,
        [],
      );
      const fName = (facultyName || '').trim().toLowerCase();
      // Filter server-side to only include drafts that have at least one slot for this faculty
      return (rows || []).map((draft: any) => {
        const rawSlots = draft.slots;
        const allSlots: any[] = typeof rawSlots === 'string' ? JSON.parse(rawSlots || '[]') : (rawSlots || []);
        const mySlots = allSlots.filter((s: any) => {
          const slotFacId = String(s.facultyId || s.faculty_id || '').trim();
          const slotEmpId = String(s.facultyEmpId || s.faculty_emp_id || s.faculty_code || '').trim();
          const slotName = String(s.facultyName || s.faculty_name || '').trim().toLowerCase();
          return (
            (facultyId && slotFacId && slotFacId === facultyId) ||
            (facultyEmpId && slotEmpId && slotEmpId === facultyEmpId) ||
            (fName && slotName && (slotName.includes(fName) || fName.includes(slotName)))
          );
        });
        if (mySlots.length === 0) return null;
        return { ...draft, slots: mySlots };
      }).filter(Boolean);
    } catch { return []; }
  }

  /**
   * Faculty: Link unit/topic/subTopic to a specific slot in a draft.
   * Sets mappingStatus = 'LINKED' on the slot.
   */
  async facultyLinkSlot(tenantSlug: string, dto: {
    draftId: string;
    slotId: string;
    unitId?: string;
    unitName?: string;
    topic?: string;
    subTopics?: string;
    competencyCodes?: string;
  }) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensureTimetableDraftsTable(slug);
    try {
      const rows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT slots FROM timetable_drafts WHERE id::text = $1 LIMIT 1`,
        [dto.draftId],
      );
      if (!rows || rows.length === 0) throw new Error('Draft not found');
      const rawSlots = rows[0].slots;
      let slots: any[] = typeof rawSlots === 'string' ? JSON.parse(rawSlots || '[]') : (rawSlots || []);
      let matched = false;
      slots = slots.map((s: any) => {
        if (String(s.id) === String(dto.slotId)) {
          matched = true;
          return {
            ...s,
            unitId: dto.unitId || s.unitId || s.unit_id,
            unit_id: dto.unitId || s.unitId || s.unit_id,
            unitName: dto.unitName || s.unitName || s.unit_name,
            unit_name: dto.unitName || s.unitName || s.unit_name,
            topic: dto.topic || s.topic,
            subTopics: dto.subTopics || s.subTopics || s.sub_topics,
            sub_topics: dto.subTopics || s.subTopics || s.sub_topics,
            competencyCodes: dto.competencyCodes || s.competencyCodes || s.competency_codes,
            competency_codes: dto.competencyCodes || s.competencyCodes || s.competency_codes,
            curriculumMappings: (dto as any).curriculumMappings || s.curriculumMappings || undefined,
            mappingStatus: 'LINKED',
            mapping_status: 'LINKED',
          };
        }
        return s;
      });
      if (!matched) throw new Error(`Slot ${dto.slotId} not found in draft`);
      await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE timetable_drafts SET slots = $1::jsonb, updated_at = NOW() WHERE id::text = $2`,
        [JSON.stringify(slots), dto.draftId],
      );
      return { success: true, message: 'Slot linked successfully', slots };
    } catch (err: any) {
      throw new BadRequestException(err.message || 'Failed to link slot');
    }
  }

  /**
   * Clerk: Copy a draft's slots to the next week (creates a new DRAFT).
   * New draft has all slots with mappingStatus = 'PENDING'.
   */
  async copyDraftToNextWeek(tenantSlug: string, user: any, draftId: string) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensureTimetableDraftsTable(slug);
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT * FROM timetable_drafts WHERE id::text = $1 LIMIT 1`,
      [draftId],
    ).catch(() => []);
    if (!rows || rows.length === 0) throw new BadRequestException('Draft not found');
    const src = rows[0];
    const rawSlots = src.slots;
    const slots: any[] = typeof rawSlots === 'string' ? JSON.parse(rawSlots || '[]') : (rawSlots || []);

    // Advance week_start / week_end by 7 days without timezone shift
    const pad = (n: number) => String(n).padStart(2, '0');
    const toYMD = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

    let srcDate = new Date();
    if (src.week_start) {
      if (src.week_start instanceof Date) {
        srcDate = new Date(src.week_start.getFullYear(), src.week_start.getMonth(), src.week_start.getDate());
      } else {
        const str = String(src.week_start).slice(0, 10);
        if (str.includes('-')) {
          const parts = str.split('-').map(Number);
          srcDate = new Date(parts[0], parts[1] - 1, parts[2]);
        } else {
          srcDate = new Date(src.week_start);
        }
      }
    } else {
      const day = srcDate.getDay();
      const diff = srcDate.getDate() - day + (day === 0 ? -6 : 1);
      srcDate = new Date(srcDate.getFullYear(), srcDate.getMonth(), diff);
    }
    const nextStart = new Date(srcDate.getFullYear(), srcDate.getMonth(), srcDate.getDate() + 7);
    const nextEnd = new Date(nextStart.getFullYear(), nextStart.getMonth(), nextStart.getDate() + 6);
    const nextStartStr = toYMD(nextStart);
    const nextEndStr = toYMD(nextEnd);

    // Keep slot copy (day, time, subject, faculty, room) but CLEAR unit, topic, subtopic for next week faculty planning
    const newSlots = slots.map((s: any) => {
      const dow = Number(s.dayOfWeek || s.day_of_week || 1);
      const slotTargetDate = new Date(nextStart.getFullYear(), nextStart.getMonth(), nextStart.getDate() + (dow - 1));
      const slotYmd = toYMD(slotTargetDate);
      const startTime = (s.startTime || s.start_time || '09:00').slice(0, 5);
      const endTime = (s.endTime || s.end_time || '10:00').slice(0, 5);

      let srmsPayload = s.srmsPayload;
      if (srmsPayload && typeof srmsPayload === 'object') {
        const improper = srmsPayload.improperEvent ? { ...srmsPayload.improperEvent } : undefined;
        if (improper) {
          improper.start = `${slotYmd} ${startTime} `;
          improper.end = `${slotYmd} ${endTime} `;
          improper.unit_id = '';
          improper.unit_name = '';
          improper.topic = '';
          improper.sub_topics = '';
          improper.competency_codes = '';
          improper.hodRemark = '';
          improper.hod_remark = '';
        }
        srmsPayload = {
          ...srmsPayload,
          improperEvent: improper,
        };
      }

      return {
        ...s,
        id: `slot_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        mappingStatus: 'PENDING',
        mapping_status: 'PENDING',
        curriculumMappings: undefined,
        unitId: '',
        unit_id: '',
        unitName: '',
        unit_name: '',
        topic: '',
        subTopics: '',
        sub_topics: '',
        competencyCodes: '',
        competency_codes: '',
        effectiveFrom: nextStartStr,
        effectiveUntil: nextEndStr,
        effective_from: nextStartStr,
        effective_until: nextEndStr,
        hodRemark: undefined,
        hod_remark: undefined,
        remark: undefined,
        srmsPayload,
      };
    });

    const createdBy = user?.userId || user?.sub || user?.id || null;
    const newTitle = `Week of ${nextStartStr} – ${nextEndStr}`;
    const res = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO timetable_drafts (
         title, department_id, batch_id, semester, academic_year, slots, status, notes, created_by,
         colg_cd, course_cd, branch_cd, batch_cd, section, week_start, week_end, hod_remarks, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'DRAFT', $7, $8, $9, $10, $11, $12, $13, $14, $15, NULL, NOW(), NOW()) RETURNING *`,
      [
        newTitle,
        src.department_id || null,
        src.batch_id || null,
        src.semester || null,
        src.academic_year || null,
        JSON.stringify(newSlots),
        src.notes || null,
        this.isUUID(createdBy) ? createdBy : null,
        src.colg_cd || null,
        src.course_cd || null,
        src.branch_cd || null,
        src.batch_cd || null,
        src.section || null,
        nextStartStr,
        nextEndStr,
      ],
    );
    const created = res[0] || { success: true };
    this.dispatchTimetableScheduleNotifications(slug, created).catch(() => { });
    return created;
  }

  /**
   * Dispatch notification alerts to assigned faculties and HOD when clerk schedules lectures
   */
  async dispatchTimetableScheduleNotifications(tenantSlug: string, draft: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    const schema = `tenant_${slug}`;
    try {
      const rawSlots = draft?.slots;
      const slots: any[] = typeof rawSlots === 'string' ? JSON.parse(rawSlots || '[]') : (rawSlots || []);
      if (!slots || slots.length === 0) return;

      const draftTitle = draft.title || 'Weekly Timetable';
      const weekStart = draft.week_start ? String(draft.week_start).slice(0, 10) : '';
      const weekEnd = draft.week_end ? String(draft.week_end).slice(0, 10) : '';
      const dateRangeStr = weekStart && weekEnd ? ` (Week: ${weekStart} to ${weekEnd})` : '';

      await this.tenantSchemaService.queryInTenant(slug, `
        CREATE TABLE IF NOT EXISTS "${schema}".notifications (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          recipient_id TEXT,
          title TEXT,
          message TEXT,
          body TEXT,
          type TEXT,
          category TEXT,
          is_read BOOLEAN DEFAULT false,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
        ALTER TABLE "${schema}".notifications ADD COLUMN IF NOT EXISTS category TEXT;
        ALTER TABLE "${schema}".notifications ADD COLUMN IF NOT EXISTS body TEXT;
      `).catch(() => { });

      const facMap = new Map<string, { facultyId: string; facultyEmpId: string; facultyName: string; slots: any[]; subjects: Set<string> }>();
      for (const s of slots) {
        const facId = String(s.facultyId || s.faculty_id || '').trim();
        const facEmpId = String(s.facultyEmpId || s.faculty_emp_id || s.faculty_code || '').trim();
        const facName = String(s.facultyName || s.faculty_name || '').trim();
        const key = facEmpId || facId || facName;
        if (!key) continue;

        if (!facMap.has(key)) {
          facMap.set(key, { facultyId: facId, facultyEmpId: facEmpId, facultyName: facName, slots: [], subjects: new Set() });
        }
        const entry = facMap.get(key)!;
        entry.slots.push(s);
        const sub = s.subjectName || s.subject_name || s.subject || s.subjectCode || '';
        if (sub) entry.subjects.add(sub);
      }

      // 1. Notify each Faculty
      for (const [, fac] of facMap.entries()) {
        const pendingCnt = fac.slots.filter((s: any) => !s.mappingStatus || s.mappingStatus === 'PENDING').length;
        const subList = Array.from(fac.subjects).slice(0, 3).join(', ');
        const title = `🗓️ Weekly Schedule Added: Planning Required`;
        const message = `Clerk scheduled ${fac.slots.length} lecture(s) for you (${subList || 'Curriculum'}) in ${draftTitle}${dateRangeStr}. ${pendingCnt > 0 ? `${pendingCnt} lecture(s) need topic & syllabus linking in Schedule Planner.` : 'All currently linked.'}`;

        const recId = fac.facultyEmpId || fac.facultyId || fac.facultyName;
        if (recId) {
          const dupCheck = await this.tenantSchemaService.queryInTenant(
            slug,
            `SELECT id FROM notifications WHERE recipient_id = $1 AND title = $2 AND created_at > NOW() - INTERVAL '4 hours' LIMIT 1`,
            [recId, title],
          ).catch(() => []);

          if (!dupCheck || dupCheck.length === 0) {
            await this.tenantSchemaService.queryInTenant(
              slug,
              `INSERT INTO notifications (id, recipient_id, title, message, body, type, category, is_read, created_at)
               VALUES (gen_random_uuid(), $1, $2, $3, $3, 'warning', 'timetable', false, NOW())`,
              [recId, title, message],
            ).catch(() => { });
          }
        }
      }

      // 2. Notify HOD
      const hodTitle = `📅 Clerk Scheduled Lectures Awaiting Review`;
      const hodMsg = `Clerk has scheduled ${slots.length} lecture(s) across ${facMap.size} faculty member(s) for ${draftTitle}${dateRangeStr}. Awaiting faculty curriculum linking before HOD approval.`;
      const dupHod = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM notifications WHERE (recipient_id = 'HOD' OR recipient_id = 'ALL_HODS') AND title = $1 AND created_at > NOW() - INTERVAL '4 hours' LIMIT 1`,
        [hodTitle],
      ).catch(() => []);

      if (!dupHod || dupHod.length === 0) {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `INSERT INTO notifications (id, recipient_id, title, message, body, type, category, is_read, created_at)
           VALUES (gen_random_uuid(), 'HOD', $1, $2, $2, 'info', 'timetable', false, NOW())`,
          [hodTitle, hodMsg],
        ).catch(() => { });
        await this.tenantSchemaService.queryInTenant(
          slug,
          `INSERT INTO notifications (id, recipient_id, title, message, body, type, category, is_read, created_at)
           VALUES (gen_random_uuid(), 'ALL_HODS', $1, $2, $2, 'info', 'timetable', false, NOW())`,
          [hodTitle, hodMsg],
        ).catch(() => { });
      }
    } catch (err: any) {
      this.logger.warn(`dispatchTimetableScheduleNotifications error: ${err.message}`);
    }
  }

  /**
   * HOD: Get compliance breakdown of which faculties have linked vs pending schedule planner slots
   */
  async getFacultyTimetableCompliance(tenantSlug: string, draftId?: string) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensureTimetableDraftsTable(slug);
    try {
      let drafts: any[] = [];
      if (draftId && this.isUUID(draftId)) {
        drafts = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT *, week_start::text AS week_start, week_end::text AS week_end FROM timetable_drafts WHERE id::text = $1`,
          [draftId],
        );
      } else {
        drafts = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT *, week_start::text AS week_start, week_end::text AS week_end FROM timetable_drafts 
           WHERE status IN ('DRAFT', 'PENDING_HOD_APPROVAL') AND slots IS NOT NULL AND jsonb_array_length(slots) > 0
           ORDER BY week_start DESC NULLS LAST, updated_at DESC LIMIT 10`,
          [],
        );
      }

      const facMap = new Map<string, {
        facultyId: string;
        facultyEmpId: string;
        facultyName: string;
        totalSlots: number;
        linkedSlots: number;
        pendingSlots: number;
        drafts: Array<{ id: string; title: string; weekStart?: string; weekEnd?: string }>;
        pendingSlotList: any[];
        subjects: string[];
      }>();

      for (const d of drafts) {
        const rawSlots = d.slots;
        const slots: any[] = typeof rawSlots === 'string' ? JSON.parse(rawSlots || '[]') : (rawSlots || []);
        for (const s of slots) {
          const facId = String(s.facultyId || s.faculty_id || '').trim();
          const facEmpId = String(s.facultyEmpId || s.faculty_emp_id || s.faculty_code || '').trim();
          const facName = String(s.facultyName || s.faculty_name || '').trim();
          const key = facEmpId || facId || facName;
          if (!key) continue;

          if (!facMap.has(key)) {
            facMap.set(key, {
              facultyId: facId,
              facultyEmpId: facEmpId,
              facultyName: facName || facEmpId || 'Faculty',
              totalSlots: 0,
              linkedSlots: 0,
              pendingSlots: 0,
              drafts: [],
              pendingSlotList: [],
              subjects: [],
            });
          }
          const item = facMap.get(key)!;
          item.totalSlots++;
          const isLinked = s.mappingStatus === 'LINKED';
          if (isLinked) {
            item.linkedSlots++;
          } else {
            item.pendingSlots++;
            item.pendingSlotList.push({
              id: s.id,
              dayOfWeek: s.dayOfWeek || s.day_of_week || 1,
              startTime: s.startTime || s.start_time || '',
              endTime: s.endTime || s.end_time || '',
              subjectName: s.subjectName || s.subject_name || s.subject || '',
              subjectCode: s.subjectCode || s.subject_code || '',
              room: s.room || '',
              draftId: d.id,
              draftTitle: d.title,
            });
          }

          const subName = s.subjectName || s.subject_name || s.subject || s.subjectCode || '';
          if (subName && !item.subjects.includes(subName)) {
            item.subjects.push(subName);
          }

          if (!item.drafts.some((x) => x.id === d.id)) {
            item.drafts.push({
              id: d.id,
              title: d.title,
              weekStart: d.week_start,
              weekEnd: d.week_end,
            });
          }
        }
      }

      const facultyCompliance = Array.from(facMap.values()).map((f) => {
        const complianceStatus = f.pendingSlots === 0 && f.totalSlots > 0 ? 'COMPLETED' : f.linkedSlots === 0 ? 'NOT_STARTED' : 'PARTIAL';
        const compliancePct = f.totalSlots > 0 ? Math.round((f.linkedSlots / f.totalSlots) * 100) : 100;
        return {
          ...f,
          complianceStatus,
          compliancePct,
        };
      }).sort((a, b) => a.compliancePct - b.compliancePct);

      const totalPendingFaculties = facultyCompliance.filter((f) => f.pendingSlots > 0).length;

      return {
        success: true,
        drafts,
        facultyCompliance,
        totalPendingFaculties,
      };
    } catch (err: any) {
      return { success: false, drafts: [], facultyCompliance: [], totalPendingFaculties: 0 };
    }
  }

  /**
   * HOD: Send an urgent reminder to a specific faculty member to link their schedule planner
   */
  async remindFacultyForPlanning(
    tenantSlug: string,
    dto: {
      draftId: string;
      facultyId?: string;
      facultyEmpId?: string;
      facultyName?: string;
      customMessage?: string;
    },
  ) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    await this.ensureTimetableDraftsTable(slug);
    try {
      const draftRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT title, week_start::text AS week_start, week_end::text AS week_end FROM timetable_drafts WHERE id::text = $1`,
        [dto.draftId],
      ).catch(() => []);
      const draft = draftRows?.[0];
      const draftTitle = draft?.title || 'Weekly Timetable';
      const dates = draft?.week_start ? ` (${draft.week_start} – ${draft.week_end})` : '';

      const recId = (dto.facultyEmpId || dto.facultyId || dto.facultyName || '').trim();
      if (!recId) throw new BadRequestException('Faculty identifier is required');

      const title = `⚠️ URGENT: Link Syllabus in Schedule Planner`;
      const message = dto.customMessage || `HOD has requested you to link your curriculum topics & syllabus for ${draftTitle}${dates}. Timetable approval is currently blocked until all lectures are linked.`;

      await this.tenantSchemaService.queryInTenant(
        slug,
        `INSERT INTO notifications (id, recipient_id, title, message, body, type, category, is_read, created_at)
         VALUES (gen_random_uuid(), $1, $2, $3, $3, 'warning', 'timetable', false, NOW())`,
        [recId, title, message],
      );

      return {
        success: true,
        message: `Reminder sent to ${dto.facultyName || recId}`,
      };
    } catch (err: any) {
      throw new BadRequestException(err.message || 'Failed to send reminder');
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // EXCEL MARK EVALUATION (UT / MID / PREU / EXTU) — PREVIEW, TEMPLATE & UPLOAD
  // ═══════════════════════════════════════════════════════════════════════════

  private normalizeExamTypeKey(rawLabel: any): string {
    const clean = String(rawLabel || '')
      .trim()
      .replace(/\s+/g, ' ')
      .toUpperCase();
    if (!clean) return '';
    const aliases: Record<string, string> = {
      'UNIT TEST': 'UT',
      '1. UT': 'UT',
      'MID TERM': 'MID',
      'MID-TERM': 'MID',
      '2. MID': 'MID',
      '1ST SESSIONAL': '1ST SESSIONAL',
      '1ST SESS': '1ST SESSIONAL',
      '1ST SESS.': '1ST SESSIONAL',
      '1 SESS': '1ST SESSIONAL',
      'FIRST SESSIONAL': '1ST SESSIONAL',
      'SESSIONAL 1': '1ST SESSIONAL',
      'SESSIONAL-1': '1ST SESSIONAL',
      '1 SESSIONAL': '1ST SESSIONAL',
      '2ND SESSIONAL': '2ND SESSIONAL',
      '2ND SESS': '2ND SESSIONAL',
      '2ND SESS.': '2ND SESSIONAL',
      '2 SESS': '2ND SESSIONAL',
      'SECOND SESSIONAL': '2ND SESSIONAL',
      'SESSIONAL 2': '2ND SESSIONAL',
      'SESSIONAL-2': '2ND SESSIONAL',
      '2 SESSIONAL': '2ND SESSIONAL',
      'PRE-UNIVERSITY': 'PREU',
      'PRE UNIVERSITY': 'PREU',
      '3. PREU': 'PREU',
      'EXTERNAL UNIV': 'EXTU',
      'EXTERNAL UNIV.': 'EXTU',
      'EXTERNAL UNIVERSITY': 'EXTU',
      '4. EXTU': 'EXTU',
      INT: 'INT',
      'INT MARKS': 'INT',
      'INT M': 'INT',
      INTERNAL: 'INT',
      'INTERNAL MARKS': 'INT',
      EXT: 'EXT',
      'EXT MARKS': 'EXT',
      'EXT M': 'EXT',
      EXTERNAL: 'EXT',
      'EXTERNAL MARKS': 'EXT',
    };
    return (aliases[clean] || clean).slice(0, 20);
  }

  private classifySubjectCategory(
    subj: any,
    practicalOverrideSet?: Set<string>,
    theoryOverrideSet?: Set<string>,
  ): 'THEORY' | 'PRACTICAL' {
    const idStr = String(subj?.id || '');
    if (practicalOverrideSet?.has(idStr)) return 'PRACTICAL';
    if (theoryOverrideSet?.has(idStr)) return 'THEORY';
    const rawType = String(subj?.type || '').trim().toUpperCase();
    const rawName = String(subj?.name || '');
    if (/\b(lab|laboratory|practical|workshop)\b/i.test(rawName)) {
      return 'PRACTICAL';
    }
    if (rawType === 'THEORY') return 'THEORY';
    if (rawType === 'PRACTICAL' || rawType === 'LAB' || rawType === 'VALUE ADDITION') {
      return 'PRACTICAL';
    }
    if (rawType && rawType !== 'THEORY') {
      return 'PRACTICAL';
    }
    if (/\b(project|viva|seminar|training|yoga|nss|design thinking|itcs|soft skill|coding)\b/i.test(rawName)) {
      return 'PRACTICAL';
    }
    return 'THEORY';
  }

  private parseExamSpecList(
    rawSpec: any,
    defaults: Array<{ key: string; label: string; total: number }>,
    fallbackTotals: Record<string, number> = {},
  ): Array<{ key: string; label: string; total: number }> {
    if (!rawSpec) return defaults;
    try {
      const parsed = typeof rawSpec === 'string' ? JSON.parse(rawSpec) : rawSpec;
      if (!Array.isArray(parsed)) return defaults;
      const seen = new Set<string>();
      const out: Array<{ key: string; label: string; total: number }> = [];
      for (const item of parsed) {
        const label = String(item?.label ?? item?.key ?? '').trim();
        const key = this.normalizeExamTypeKey(label || item?.key);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const total = Number(item?.total);
        out.push({
          key,
          label: label || key,
          total: !isNaN(total) && total > 0 ? total : fallbackTotals[key] || 100,
        });
      }
      return out;
    } catch {
      return defaults;
    }
  }

  private sortExamTypesCanonical(types: Iterable<string>): string[] {
    const canonical = ['UT', 'MID', '1ST SESSIONAL', '2ND SESSIONAL', 'PREU', 'EXTU', 'INT', 'EXT'];
    const unique = Array.from(new Set(Array.from(types).map((t) => this.normalizeExamTypeKey(t)).filter(Boolean)));
    return unique.sort((a, b) => {
      const ia = canonical.indexOf(a);
      const ib = canonical.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
  }

  private parseExamTypes(rawExams?: string | string[]): string[] {
    const list = Array.isArray(rawExams)
      ? rawExams
      : String(rawExams || 'UT')
        .split(',')
        .map((s) => this.normalizeExamTypeKey(s))
        .filter(Boolean);
    const unique = Array.from(new Set(list));
    return unique.length > 0 ? unique : ['UT'];
  }

  private parseExamTotals(rawTotals?: any): Record<string, number> {
    const defaults: Record<string, number> = {
      UT: 30,
      MID: 50,
      '1ST SESSIONAL': 50,
      '2ND SESSIONAL': 50,
      PREU: 100,
      EXTU: 100,
      INT: 50,
      EXT: 50,
    };
    if (!rawTotals) return defaults;
    try {
      const obj = typeof rawTotals === 'string' ? JSON.parse(rawTotals) : rawTotals;
      if (obj && typeof obj === 'object') {
        for (const [k, rawV] of Object.entries(obj)) {
          const normKey = this.normalizeExamTypeKey(k);
          const v = Number(rawV);
          if (normKey && !isNaN(v) && v > 0) defaults[normKey] = v;
        }
      }
    } catch { }
    return defaults;
  }

  private async ensureExamMarksTable(slug: string) {
    const resolved = this.tenantSchemaService.resolveTenantSlug(slug);
    if (!resolved) return;
    const schema = `tenant_${resolved}`;
    if (ExaminationService.ensuredExamMarksSchemas.has(schema)) return;
    if (ExaminationService.inFlightExamMarksEnsure.has(schema)) {
      return await ExaminationService.inFlightExamMarksEnsure.get(schema);
    }

    const promise = (async () => {
      const ds = this.tenantSchemaService.getDataSource();
      try {
        const exists = await ds
          .query(
            `SELECT 1 FROM information_schema.tables WHERE table_schema = $1 AND table_name = 'exam_marks_bulk' LIMIT 1`,
            [schema],
          )
          .catch(() => []);
        if (exists.length === 0) {
          await ds.query(
            `CREATE TABLE IF NOT EXISTS "${schema}".exam_marks_bulk (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               student_id UUID NOT NULL,
               subject_id UUID NOT NULL,
               subject_code VARCHAR(100),
               exam_type VARCHAR(20) NOT NULL,
               obt_marks NUMERIC(8,2) NOT NULL DEFAULT 0,
               total_marks NUMERIC(8,2) NOT NULL DEFAULT 0,
               course_cd VARCHAR(50),
               branch_cd VARCHAR(50),
               batch_cd VARCHAR(50),
               sem_cd VARCHAR(20),
               sec_cd VARCHAR(20),
               marked_by UUID,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               CONSTRAINT uq_exam_marks_bulk UNIQUE (student_id, subject_id, exam_type, sem_cd)
             )`,
          ).catch(() => { });
        }
        await Promise.all([
          ds.query(`CREATE INDEX IF NOT EXISTS idx_exam_marks_bulk_student ON "${schema}".exam_marks_bulk (student_id)`).catch(() => { }),
          ds.query(`CREATE INDEX IF NOT EXISTS idx_exam_marks_bulk_filter ON "${schema}".exam_marks_bulk (course_cd, branch_cd, batch_cd, sem_cd)`).catch(() => { }),
          ds.query(`CREATE INDEX IF NOT EXISTS idx_exam_marks_bulk_subject_exam ON "${schema}".exam_marks_bulk (subject_id, exam_type)`).catch(() => { }),
        ]);
        ExaminationService.ensuredExamMarksSchemas.add(schema);
      } finally {
        ExaminationService.inFlightExamMarksEnsure.delete(schema);
      }
    })();

    ExaminationService.inFlightExamMarksEnsure.set(schema, promise);
    return await promise;
  }

  async getExcelMarksPreview(tenantSlug: string, query: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    const schema = `tenant_${slug}`;
    const examTotals = this.parseExamTotals(query.examTotals);
    const legacyExamKeys = this.parseExamTypes(query.exams);
    const legacyTheoryDefaults = legacyExamKeys.map((k) => ({ key: k, label: k, total: examTotals[k] || 100 }));
    const theoryExams = query.theoryExams !== undefined
      ? this.parseExamSpecList(query.theoryExams, legacyTheoryDefaults, examTotals)
      : legacyTheoryDefaults;
    const practicalDefaults = [
      { key: 'INT', label: 'INT Marks', total: examTotals.INT || 50 },
      { key: 'EXT', label: 'EXT Marks', total: examTotals.EXT || 50 },
    ];
    const practicalExams = query.practicalExams !== undefined
      ? this.parseExamSpecList(query.practicalExams, practicalDefaults, examTotals)
      : practicalDefaults;

    await Promise.all([
      this.ensureExamMarksTable(slug),
      this.ensurePaperModeColumn(slug),
    ]);

    const ds = this.tenantSchemaService.getDataSource();
    const tenantRows = await ds
      .query(`SELECT code, slug, name FROM public.tenants WHERE LOWER(slug) = $1 LIMIT 1`, [slug.toLowerCase()])
      .catch(() => []);
    const colgCd = String(query.collegeCode || tenantRows[0]?.code || slug).trim();

    const courseCd = String(query.courseCd || query.course_cd || '').trim();
    const rawBranch = String(query.branchCd || query.branch_cd || query.departmentId || '').trim();
    const rawBatch = String(query.batchId || query.batch_cd || '').trim();
    const semCd = String(query.semester || query.sem_cd || '').replace(/\D/g, '').trim() || '1';
    const rawSec = String(query.section || query.sec_cd || 'ALL').trim();
    const secCd = rawSec.toUpperCase() === 'ALL' ? 'ALL' : rawSec;

    // 1. Resolve Branch / Department (course-scoped so shared branch_cd e.g. '1' never mixes courses)
    const { deptId, deptName, branchCd } = await this.resolveCourseScopedDepartment(
      ds,
      schema,
      rawBranch,
      courseCd,
    );

    // 2. Resolve Batch (course-scoped so shared batch_cd e.g. '16' resolves to the matching course)
    const { batchUuid, batchCd, batchYear } = await this.resolveCourseScopedBatch(
      ds,
      schema,
      rawBatch,
      courseCd,
    );

    // 3. Resolve Section UUID
    let sectionUuid = '';
    if (secCd && secCd !== 'ALL') {
      const secRows = await ds
        .query(
          `SELECT id, code, name FROM "${schema}".sections WHERE (LOWER(code) = LOWER($1) OR LOWER(name) ILIKE $2) LIMIT 1`,
          [secCd, `%${secCd}%`],
        )
        .catch(() => []);
      if (secRows[0]) sectionUuid = secRows[0].id;
    }

    // 4. Fetch Subjects from Subject Master (including type, batch_cd & sem_cd for Theory/Practical categorization)
    const allSubjects = await ds
      .query(
        `SELECT id, code, name, sub_addinfo, type, course_cd, branch_cd, department_id, batch_cd, batch_id, sem_cd, semester FROM "${schema}".subjects WHERE is_active = true ORDER BY code ASC`,
      )
      .catch(() =>
        ds
          .query(`SELECT id, code, name, sub_addinfo, type, course_cd, branch_cd, department_id, batch_cd, batch_id, semester FROM "${schema}".subjects WHERE is_active = true ORDER BY code ASC`)
          .catch(() =>
            ds
              .query(`SELECT id, code, name, course_cd, branch_cd, department_id, semester FROM "${schema}".subjects WHERE is_active = true ORDER BY code ASC`)
              .catch(() =>
                ds
                  .query(`SELECT id, code, name, course_cd, branch_cd, department_id FROM "${schema}".subjects WHERE is_active = true ORDER BY code ASC`)
                  .catch(() => []),
              ),
          ),
      );

    const allOfferings = await ds
      .query(`SELECT subject_id, subject_code, course_cd, branch_cd, semester, batch_id FROM "${schema}".subject_offerings WHERE is_active = true`)
      .catch(() => []);

    const baseMatchedSubjects = allSubjects.filter((s: any) => {
      const sCrs = String(s.course_cd || '').trim().toLowerCase();
      const sBr = String(s.branch_cd || '').trim().toLowerCase();
      const sDept = String(s.department_id || '').trim().toLowerCase();
      const sSem = String(s.sem_cd || s.semester || '').replace(/\D/g, '').trim();

      if (courseCd && courseCd.toUpperCase() !== 'ALL' && sCrs && sCrs !== courseCd.toLowerCase()) return false;
      if (branchCd && branchCd.toUpperCase() !== 'ALL') {
        const brLow = branchCd.toLowerCase();
        const rawBrLow = String(rawBranch || '').trim().toLowerCase();
        const deptLow = deptId.toLowerCase();
        const brMatches = Boolean(sBr && (sBr === brLow || (rawBrLow && sBr === rawBrLow)));
        const deptMatches = Boolean(deptLow && sDept && sDept === deptLow);
        if ((sBr || sDept) && !brMatches && !deptMatches) return false;
      }
      if (semCd) {
        if (sSem && sSem !== semCd) return false;
        if (!sSem && allOfferings.length > 0) {
          const hasOff = allOfferings.some((o: any) => String(o.subject_id) === String(s.id) || String(o.subject_code) === String(s.code));
          if (hasOff) {
            const matchesOff = allOfferings.some(
              (o: any) =>
                (String(o.subject_id) === String(s.id) || String(o.subject_code) === String(s.code)) &&
                (!o.semester || String(o.semester).replace(/\D/g, '') === semCd) &&
                (!courseCd || !o.course_cd || String(o.course_cd).toLowerCase() === courseCd.toLowerCase()),
            );
            if (!matchesOff) return false;
          }
        }
      }
      return true;
    });

    // Narrow to exact batch subjects when subjects carry batch metadata for the chosen batch
    let cohortSubjects = baseMatchedSubjects;
    if (batchCd && batchCd !== 'ALL') {
      const batchTargets = new Set([batchUuid, batchCd, batchYear, rawBatch].filter(Boolean).map((v) => String(v).trim().toLowerCase()));
      const exactBatchMatched = baseMatchedSubjects.filter((s: any) => {
        const sbCd = String(s.batch_cd || '').trim().toLowerCase();
        const sbId = String(s.batch_id || '').trim().toLowerCase();
        return (sbCd && batchTargets.has(sbCd)) || (sbId && batchTargets.has(sbId));
      });
      if (exactBatchMatched.length > 0) {
        const batchless = baseMatchedSubjects.filter((s: any) => !s.batch_cd && !s.batch_id);
        cohortSubjects = [...exactBatchMatched, ...batchless];
      }
    }

    const parseIdCsv = (raw: any): string[] =>
      String(raw || '')
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);

    const theorySelIds = parseIdCsv(query.theorySubjectIds);
    const practicalSelIds = parseIdCsv(query.practicalSubjectIds);
    const combinedSelIds = parseIdCsv(query.subjectIds);
    const theoryOverrideSet = new Set(theorySelIds);
    const practicalOverrideSet = new Set(practicalSelIds);

    const availableSubjects = cohortSubjects.map((s: any) => ({
      id: String(s.id),
      code: String(s.code || s.id),
      sub_addinfo: cleanSubjectAddInfo(s.sub_addinfo, s.code) || undefined,
      name: String(s.name || s.code),
      type: String(s.type || '').trim() || 'OTHER',
      batch_cd: s.batch_cd ? String(s.batch_cd) : undefined,
      category: this.classifySubjectCategory(s, practicalOverrideSet, theoryOverrideSet),
    }));

    const hasExplicitSelection =
      String(query.hasSubjectSelection || '').toLowerCase() === 'true' ||
      theorySelIds.length > 0 ||
      practicalSelIds.length > 0 ||
      combinedSelIds.length > 0;

    let selectedSubjects: any[];
    if (hasExplicitSelection) {
      const byId = new Map<string, any>(availableSubjects.map((s: any) => [String(s.id), s]));
      const orderedIds =
        theorySelIds.length > 0 || practicalSelIds.length > 0
          ? [...theorySelIds, ...practicalSelIds.filter((id) => !theorySelIds.includes(id))]
          : combinedSelIds;
      selectedSubjects = orderedIds.map((id) => byId.get(String(id))).filter(Boolean);
    } else {
      selectedSubjects = availableSubjects;
    }

    // Attach category-specific columns to each active subject
    const matchedSubjects = selectedSubjects
      .map((s: any) => {
        const cat = this.classifySubjectCategory(s, practicalOverrideSet, theoryOverrideSet);
        const subjExams = cat === 'PRACTICAL' ? practicalExams : theoryExams;
        return { ...s, category: cat, exams: subjExams };
      })
      .filter((s: any) => s.exams.length > 0);

    const allActiveExamKeys = Array.from(
      new Set([
        ...theoryExams.map((e) => e.key),
        ...practicalExams.map((e) => e.key),
      ]),
    );

    // 5. Fetch Students (joining student_admissions just like Student Directory)
    const allStudents = await ds
      .query(
        `SELECT DISTINCT ON (s.id)
                s.id, s.rollno, s.registration_no, s.name,
                COALESCE(sa.course_code, s.course_cd) AS course_cd,
                sa.course_id::text AS sa_course_id,
                COALESCE(sa.branch_id::text, s.branch_id::text) AS branch_id,
                sa.branch_code AS sa_branch_code,
                sa.branch_name AS sa_branch_name,
                s.department_id::text AS department_id,
                COALESCE(sa.batch_id::text, s.batch_id::text) AS batch_id,
                COALESCE(sa.batch_code, s.batch_cd) AS batch_cd,
                s.admission_year::text AS admission_year,
                s.section_id::text AS section_id
         FROM "${schema}".students s
         LEFT JOIN "${schema}".student_admissions sa ON sa.student_id::text = s.id::text
         WHERE COALESCE(s.is_active, true) = true
         ORDER BY s.id`,
      )
      .catch(() => []);

    const matchedStudents = allStudents
      .filter((st: any) => {
        const stCrs = String(st.course_cd || '').trim().toLowerCase();
        const stSaCrsId = String(st.sa_course_id || '').trim().toLowerCase();
        const stDept = String(st.department_id || '').trim().toLowerCase();
        const stBr = String(st.branch_id || '').trim().toLowerCase();
        const stSaBrCode = String(st.sa_branch_code || '').trim().toLowerCase();
        const stSaBrName = String(st.sa_branch_name || '').trim().toLowerCase();
        const stBatchId = String(st.batch_id || '').trim().toLowerCase();
        const stBatchCd = String(st.batch_cd || '').trim().toLowerCase();
        const stAdmYear = String(st.admission_year || '').trim().toLowerCase();

        if (courseCd && courseCd !== 'ALL') {
          const crsLow = courseCd.toLowerCase();
          if ((stCrs || stSaCrsId) && stCrs !== crsLow && stSaCrsId !== crsLow) return false;
        }
        if (branchCd && branchCd !== 'ALL') {
          const brLow = branchCd.toLowerCase();
          const rawBrLow = rawBranch.toLowerCase();
          const deptLow = deptId.toLowerCase();
          const deptNameLow = deptName.toLowerCase();
          if (stDept || stBr || stSaBrCode || stSaBrName) {
            const ok =
              (deptLow && (stDept === deptLow || stBr === deptLow)) ||
              stBr === brLow ||
              stBr === rawBrLow ||
              stDept === brLow ||
              stDept === rawBrLow ||
              stSaBrCode === brLow ||
              stSaBrCode === rawBrLow ||
              (deptNameLow && stSaBrName && (stSaBrName.includes(deptNameLow) || deptNameLow.includes(stSaBrName)));
            if (!ok) return false;
          }
        }
        if (batchCd && batchCd !== 'ALL') {
          if (stBatchId || stBatchCd || stAdmYear) {
            const targets = [batchUuid, batchCd, batchYear, rawBatch].map((v) => String(v || '').trim().toLowerCase()).filter(Boolean);
            if (!targets.includes(stBatchId) && !targets.includes(stBatchCd) && !targets.includes(stAdmYear)) return false;
          }
        }
        if (secCd && secCd !== 'ALL' && sectionUuid && st.section_id && String(st.section_id) !== String(sectionUuid)) {
          return false;
        }
        return true;
      })
      .sort((a: any, b: any) => {
        const ka = String(resolvePrimaryRegNo(a) || a.name || '').toLowerCase();
        const kb = String(resolvePrimaryRegNo(b) || b.name || '').toLowerCase();
        return ka.localeCompare(kb, undefined, { numeric: true });
      });

    // 6. Fetch saved marks for preview
    const markMap = new Map<string, { obt: number; total: number }>();
    if (matchedSubjects.length > 0 && matchedStudents.length > 0 && allActiveExamKeys.length > 0) {
      const subjIds = matchedSubjects.map((s: any) => String(s.id));
      const studIds = matchedStudents.map((st: any) => String(st.id));
      const markRows = await ds
        .query(
          `SELECT student_id::text AS student_id, subject_id::text AS subject_id, exam_type, obt_marks, total_marks
           FROM "${schema}".exam_marks_bulk
           WHERE subject_id::text = ANY($1::text[])
             AND student_id::text = ANY($2::text[])
             AND exam_type = ANY($3::text[])
             AND COALESCE(sem_cd, '') = COALESCE($4, '')`,
          [subjIds, studIds, allActiveExamKeys, semCd],
        )
        .catch(() => []);

      for (const m of markRows) {
        const exKey = this.normalizeExamTypeKey(m.exam_type);
        markMap.set(`${m.student_id}::${m.subject_id}::${exKey}`, {
          obt: Number(m.obt_marks || 0),
          total: Number(m.total_marks || 0),
        });
      }
    }

    const formattedStudents = matchedStudents.map((st: any, idx: number) => {
      const marks: Record<string, Record<string, { obt: number; total: number }>> = {};
      let totalObt = 0;
      let totalMax = 0;

      for (const subj of matchedSubjects) {
        marks[String(subj.id)] = {};
        for (const ex of subj.exams as Array<{ key: string; label: string; total: number }>) {
          const rec = markMap.get(`${st.id}::${subj.id}::${ex.key}`);
          if (rec) {
            marks[String(subj.id)][ex.key] = rec;
            totalObt += rec.obt;
            totalMax += rec.total;
          }
        }
      }

      const overallPct = totalMax > 0 ? Number(((totalObt / totalMax) * 100).toFixed(1)) : null;

      const regVal = resolvePrimaryRegNo(st);
      const rollVal = resolveStudentRollNo(st);

      return {
        sl_no: idx + 1,
        id: st.id,
        reg_no: regVal,
        roll_no: rollVal,
        registration_no: st.registration_no || regVal,
        university_roll_no: rollVal,
        student_name: st.name || 'Student',
        colg_cd: colgCd,
        course_cd: courseCd || st.course_cd || '',
        branch_cd: branchCd || '',
        batch_cd: batchCd || st.batch_cd || '',
        sem_cd: semCd,
        sec_cd: secCd,
        marks,
        total_obt: totalObt,
        total_max: totalMax,
        overall_pct: overallPct,
      };
    });

    return {
      codes: {
        colg_cd: colgCd,
        course_cd: courseCd,
        branch_cd: branchCd,
        batch_cd: batchCd,
        sem_cd: semCd,
        sec_cd: secCd,
      },
      examTypes: allActiveExamKeys,
      theoryExams,
      practicalExams,
      availableSubjects,
      subjects: matchedSubjects.map((s: any) => ({
        id: s.id,
        code: s.code || s.id,
        sub_addinfo: s.sub_addinfo || undefined,
        name: s.name || s.code,
        type: s.type,
        batch_cd: s.batch_cd,
        category: s.category,
        exams: s.exams,
      })),
      students: formattedStudents,
    };
  }

  async generateExcelMarksTemplate(tenantSlug: string, query: any): Promise<{ buffer: Buffer; filename: string }> {
    const preview = await this.getExcelMarksPreview(tenantSlug, query);
    const { codes, examTypes, subjects, students } = preview;
    const examTotals = this.parseExamTotals(query.examTotals);

    const ExcelJS = require('exceljs') as typeof import('exceljs');
    const wb = new ExcelJS.Workbook();
    const sheetTitle = `Marks_${codes.course_cd || 'Sheet'}`.slice(0, 31);
    const ws = wb.addWorksheet(sheetTitle, {
      views: [{ state: 'frozen', xSplit: 4, ySplit: 3 }],
    });

    const baseHeaders = ['sl_no', 'reg_no', 'roll_no', 'student_name', 'colg_cd', 'course_cd', 'branch_cd', 'batch_cd', 'sem_cd', 'sec_cd'];
    const subjectColors = ['FFF36C21', 'FF5B4BFF', 'FF0D9488', 'FF0284C7', 'FF7C3AED', 'FFDB2777'];
    const examColors: Record<string, string> = {
      UT: 'FF4F46E5',
      MID: 'FF0D9488',
      '1ST SESSIONAL': 'FF0D9488',
      '2ND SESSIONAL': 'FF0284C7',
      PREU: 'FFD97706',
      EXTU: 'FFE11D48',
      INT: 'FF0891B2',
      EXT: 'FF059669',
    };
    const headerBorder: Partial<ExcelJS.Borders> = {
      top: { style: 'thin', color: { argb: 'FFFFFFFF' } },
      left: { style: 'thin', color: { argb: 'FFFFFFFF' } },
      bottom: { style: 'thin', color: { argb: 'FFFFFFFF' } },
      right: { style: 'thin', color: { argb: 'FFFFFFFF' } },
    };
    const cellBorder: Partial<ExcelJS.Borders> = {
      top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    };

    const r1 = ws.getRow(1);
    const r2 = ws.getRow(2);
    const r3 = ws.getRow(3);
    r1.height = 36;
    r2.height = 22;
    r3.height = 20;

    // Columns A..J merged vertically across Rows 1..3
    baseHeaders.forEach((h, idx) => {
      const colNum = idx + 1;
      const cell = r1.getCell(colNum);
      cell.value = h;
      ws.mergeCells(1, colNum, 3, colNum);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2D2575' } };
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = headerBorder;
      r2.getCell(colNum).border = headerBorder;
      r3.getCell(colNum).border = headerBorder;
    });

    // Build variable-width Subject column spans dynamically (Theory exams vs Practical INT Marks / EXT Marks)
    const subjectColumnSpans: Array<{ subj: any; startCol: number; exams: Array<{ key: string; label: string; total: number }> }> = [];
    let colCursor = baseHeaders.length + 1;
    subjects.forEach((subj: any) => {
      const subjExams: Array<{ key: string; label: string; total: number }> =
        Array.isArray(subj.exams) && subj.exams.length > 0
          ? subj.exams
          : examTypes.map((k: string) => ({ key: k, label: k, total: examTotals[k] || 100 }));
      subjectColumnSpans.push({ subj, startCol: colCursor, exams: subjExams });
      colCursor += subjExams.length * 2;
    });

    subjectColumnSpans.forEach(({ subj, startCol, exams: subjExams }, sIdx) => {
      const colsForSubj = subjExams.length * 2;
      const subjEndCol = startCol + colsForSubj - 1;
      const isPractical = subj.category === 'PRACTICAL';
      const colorArgb = isPractical ? 'FF0F766E' : subjectColors[sIdx % subjectColors.length];
      const subjCode = String(subj.code || '').trim();
      const topLabel = formatSubjectHeaderLabel(subj.name, subj.sub_addinfo, subjCode);

      const topCell = r1.getCell(startCol);
      topCell.value = topLabel
        ? {
          richText: [
            { text: `${topLabel}\n`, font: { name: 'Calibri', size: 9, bold: false, color: { argb: 'FFF1F5F9' } } },
            { text: subjCode, font: { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } } },
          ],
        }
        : subjCode;

      if (subjEndCol > startCol) {
        ws.mergeCells(1, startCol, 1, subjEndCol);
      }
      topCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colorArgb } };
      topCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      topCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      for (let c = startCol; c <= subjEndCol; c++) {
        r1.getCell(c).border = headerBorder;
      }

      const obtLabel = isPractical ? 'Obt Marks' : 'OBT M';
      const totLabel = isPractical ? 'Total Marks' : 'Total M';

      subjExams.forEach((ex, eIdx) => {
        const exStartCol = startCol + eIdx * 2;
        const exEndCol = exStartCol + 1;
        const exCell = r2.getCell(exStartCol);
        exCell.value = ex.label;
        ws.mergeCells(2, exStartCol, 2, exEndCol);
        exCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: examColors[ex.key] || (isPractical ? 'FF0891B2' : 'FF4F46E5') } };
        exCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        exCell.alignment = { horizontal: 'center', vertical: 'middle' };
        exCell.border = headerBorder;
        r2.getCell(exEndCol).border = headerBorder;

        const obtCell = r3.getCell(exStartCol);
        obtCell.value = obtLabel;
        obtCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isPractical ? 'FF134E4A' : 'FF231C5C' } };
        obtCell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
        obtCell.alignment = { horizontal: 'center', vertical: 'middle' };
        obtCell.border = headerBorder;

        const totCell = r3.getCell(exEndCol);
        totCell.value = totLabel;
        totCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isPractical ? 'FF134E4A' : 'FF231C5C' } };
        totCell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
        totCell.alignment = { horizontal: 'center', vertical: 'middle' };
        totCell.border = headerBorder;
      });
    });

    // Student rows (Row 4+)
    students.forEach((st: any, rowIdx: number) => {
      const row = ws.getRow(4 + rowIdx);
      row.height = 20;
      const isEven = rowIdx % 2 === 1;
      const rowBg = isEven ? 'FFF8FAFC' : 'FFFFFFFF';

      const regVal = st.reg_no || st.registration_no || '';
      const rollVal =
        st.university_roll_no !== undefined
          ? st.university_roll_no
          : st.roll_no && st.roll_no !== regVal
            ? st.roll_no
            : '';
      const vals = [st.sl_no, regVal, rollVal, st.student_name, st.colg_cd, st.course_cd, st.branch_cd, st.batch_cd, st.sem_cd, st.sec_cd];
      vals.forEach((v, cIdx) => {
        const c = row.getCell(cIdx + 1);
        const isIdCol = cIdx === 1 || cIdx === 2;
        c.value = isIdCol ? String(v ?? '') : v;
        if (isIdCol) c.numFmt = '@';
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowBg } };
        c.font = { name: 'Calibri', size: 10, bold: cIdx >= 1 && cIdx <= 3, color: { argb: 'FF1E293B' } };
        c.alignment = { horizontal: cIdx === 3 ? 'left' : 'center', vertical: 'middle' };
        c.border = cellBorder;
      });

      subjectColumnSpans.forEach(({ subj, startCol, exams: subjExams }) => {
        subjExams.forEach((ex, eIdx) => {
          const exStartCol = startCol + eIdx * 2;
          const saved = st.marks?.[String(subj.id)]?.[ex.key];

          const obtC = row.getCell(exStartCol);
          obtC.value = saved && saved.total > 0 ? saved.obt : '';
          obtC.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isEven ? 'FFFFFBEB' : 'FFFFFFFF' } };
          obtC.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
          obtC.alignment = { horizontal: 'center', vertical: 'middle' };
          obtC.border = cellBorder;

          const totC = row.getCell(exStartCol + 1);
          totC.value = saved && saved.total > 0 ? saved.total : (ex.total || examTotals[ex.key] || 100);
          totC.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isEven ? 'FFF1F5F9' : 'FFF8FAFC' } };
          totC.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF475569' } };
          totC.alignment = { horizontal: 'center', vertical: 'middle' };
          totC.border = cellBorder;
        });
      });
    });

    const baseWidths = [7, 16, 18, 26, 11, 14, 14, 10, 9, 9];
    baseWidths.forEach((w, idx) => {
      ws.getColumn(idx + 1).width = w;
    });
    subjectColumnSpans.forEach(({ subj, startCol, exams: subjExams }) => {
      const colsForSubj = subjExams.length * 2;
      const topLabel = formatSubjectHeaderLabel(subj.name, subj.sub_addinfo, subj.code);
      const labelLen = Math.max(topLabel.length, String(subj.code || '').length + 2);
      const minW = subj.category === 'PRACTICAL' ? 12 : 10;
      const colW = Math.max(minW, Math.min(18, Math.ceil(labelLen / Math.max(1, colsForSubj)) + 2));
      for (let c = startCol; c < startCol + colsForSubj; c++) {
        ws.getColumn(c).width = colW;
      }
    });

    const outBuf = await wb.xlsx.writeBuffer();
    const buffer = Buffer.from(outBuf as ArrayBuffer);
    const exTag = examTypes.join('_') || 'TEMPLATE';
    const filename = `FORMAT_MARKS_${codes.course_cd || 'ALL'}_SEM${codes.sem_cd}_${exTag}.xlsx`.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 120);
    return { buffer, filename };
  }

  /**
   * Resolve department/branch UUID, code, and name prioritized by course_cd so shared codes
   * (e.g. branch_cd='1' across B.Tech CSE and M.Pharm) do not resolve across courses.
   */
  private async resolveCourseScopedDepartment(
    ds: ReturnType<TenantSchemaService['getDataSource']>,
    schema: string,
    rawBranch: string,
    courseCd: string,
  ): Promise<{ deptId: string; deptName: string; branchCd: string }> {
    const branchInput = String(rawBranch || '').trim();
    if (!branchInput || branchInput.toUpperCase() === 'ALL') {
      return { deptId: '', deptName: '', branchCd: branchInput };
    }
    const courseKey = courseCd && courseCd.toUpperCase() !== 'ALL' ? courseCd.trim() : '';
    const deptRows = await ds
      .query(
        `SELECT id, code, branch_cd, name
         FROM "${schema}".departments
         WHERE id::text = $1
            OR LOWER(code) = LOWER($1)
            OR LOWER(COALESCE(branch_cd, '')) = LOWER($1)
            OR LOWER(REGEXP_REPLACE(TRIM(COALESCE(name, '')), '^\\((.+)\\)$', '\\1')) = LOWER(REGEXP_REPLACE(TRIM($1), '^\\((.+)\\)$', '\\1'))
         ORDER BY
           CASE WHEN $2 <> '' AND LOWER(COALESCE(course_cd, '')) = LOWER($2) THEN 0 ELSE 1 END,
           CASE WHEN id::text = $1 THEN 0 WHEN LOWER(COALESCE(branch_cd, '')) = LOWER($1) THEN 1 ELSE 2 END
         LIMIT 1`,
        [branchInput, courseKey],
      )
      .catch(() =>
        ds
          .query(
            `SELECT id, code, NULL::text AS branch_cd, name
             FROM "${schema}".departments
             WHERE id::text = $1
                OR LOWER(code) = LOWER($1)
                OR LOWER(REGEXP_REPLACE(TRIM(COALESCE(name, '')), '^\\((.+)\\)$', '\\1')) = LOWER(REGEXP_REPLACE(TRIM($1), '^\\((.+)\\)$', '\\1'))
             LIMIT 1`,
            [branchInput],
          )
          .catch(() => []),
      );
    const row = deptRows[0];
    return {
      deptId: row?.id || '',
      deptName: row?.name || '',
      branchCd: row?.branch_cd || row?.code || branchInput,
    };
  }

  /**
   * Resolve batch UUID, code, and year prioritized by course_cd so shared batch codes
   * (e.g. batch_cd='16' across multiple courses/years) resolve to the requested course.
   */
  private async resolveCourseScopedBatch(
    ds: ReturnType<TenantSchemaService['getDataSource']>,
    schema: string,
    rawBatch: string,
    courseCd: string,
  ): Promise<{ batchUuid: string; batchCd: string; batchYear: string }> {
    const batchInput = String(rawBatch || '').trim();
    if (!batchInput || batchInput.toUpperCase() === 'ALL') {
      return { batchUuid: '', batchCd: batchInput, batchYear: '' };
    }
    const courseKey = courseCd && courseCd.toUpperCase() !== 'ALL' ? courseCd.trim() : '';
    const batchRows = await ds
      .query(
        `SELECT id, code, batch_cd, year
         FROM "${schema}".batches
         WHERE id::text = $1
            OR LOWER(code) = LOWER($1)
            OR LOWER(COALESCE(batch_cd, '')) = LOWER($1)
            OR year::text = $1
         ORDER BY
           CASE WHEN $2 <> '' AND LOWER(COALESCE(course_cd, '')) = LOWER($2) THEN 0 ELSE 1 END,
           CASE WHEN id::text = $1 THEN 0 WHEN LOWER(COALESCE(batch_cd, '')) = LOWER($1) THEN 1 ELSE 2 END
         LIMIT 1`,
        [batchInput, courseKey],
      )
      .catch(() =>
        ds
          .query(
            `SELECT id, code, code AS batch_cd, year
             FROM "${schema}".batches
             WHERE id::text = $1 OR LOWER(code) = LOWER($1) OR year::text = $1
             ORDER BY CASE WHEN $2 <> '' AND LOWER(COALESCE(course_cd, '')) = LOWER($2) THEN 0 ELSE 1 END
             LIMIT 1`,
            [batchInput, courseKey],
          )
          .catch(() =>
            ds
              .query(
                `SELECT id, code, code AS batch_cd, year FROM "${schema}".batches WHERE id::text = $1 OR LOWER(code) = LOWER($1) OR year::text = $1 LIMIT 1`,
                [batchInput],
              )
              .catch(() => []),
          ),
      );
    const row = batchRows[0];
    return {
      batchUuid: row?.id || '',
      batchCd: row?.batch_cd || row?.code || batchInput,
      batchYear: String(row?.year || '').trim(),
    };
  }

  async uploadExcelMarks(tenantSlug: string, body: any, user?: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    const schema = `tenant_${slug}`;
    if (!body?.fileBase64) {
      throw new BadRequestException('No Excel file data provided.');
    }

    await Promise.all([
      this.ensureExamMarksTable(slug),
      this.ensurePaperModeColumn(slug),
    ]);

    const base64Data = String(body.fileBase64).replace(/^data:.*?;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');
    const wb = XLSX.read(buffer, { type: 'buffer' });
    const firstSheet = wb.SheetNames[0];
    if (!firstSheet) {
      throw new BadRequestException('Uploaded Excel workbook has no sheets.');
    }

    const ws = wb.Sheets[firstSheet];
    const rows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    if (rows.length < 4) {
      throw new BadRequestException('Excel sheet must have 3 header rows (Subject, Exam Type, OBT M / Total M) and at least one student row (Row 4+).');
    }

    const row1 = rows[0] || [];
    const row2 = rows[1] || [];
    const row3 = rows[2] || [];
    const cols = detectExcelBaseColumns(row1);

    const dataRows = rows
      .slice(3)
      .filter(
        (r) =>
          r &&
          (String(r[cols.regCol] ?? '').trim() ||
            (cols.rollCol >= 0 && String(r[cols.rollCol] ?? '').trim()) ||
            String(r[cols.nameCol] ?? '').trim()),
      );
    if (dataRows.length === 0) {
      throw new BadRequestException('No student rows found in Excel file.');
    }

    const sampleRow = dataRows[0];
    const courseCd = String(sampleRow[cols.courseCol] || body.courseCd || '').trim();
    const rawBranchCd = String(sampleRow[cols.branchCol] || body.branchCd || '').trim();
    const rawBatchCd = String(sampleRow[cols.batchCol] || body.batchId || '').trim();
    const semCd = String(sampleRow[cols.semCol] || body.semester || '1').replace(/\D/g, '').trim() || '1';
    const secCd = String(sampleRow[cols.secCol] || body.section || 'ALL').trim() || 'ALL';

    const ds = this.tenantSchemaService.getDataSource();
    const [allSubjects, allStudents, deptRes, batchRes] = await Promise.all([
      ds
        .query(
          `SELECT id, code, name, sub_addinfo, course_cd, branch_cd, department_id, sem_cd, semester FROM "${schema}".subjects`,
        )
        .catch(() =>
          ds
            .query(`SELECT id, code, name, department_id FROM "${schema}".subjects`)
            .catch(() => ds.query(`SELECT id, code, name FROM "${schema}".subjects`).catch(() => [])),
        ),
      ds
        .query(
          `SELECT DISTINCT ON (s.id)
                  s.id, s.rollno, s.registration_no, s.name,
                  COALESCE(sa.course_code, s.course_cd) AS course_cd,
                  sa.course_id::text AS sa_course_id,
                  COALESCE(sa.branch_id::text, s.branch_id::text) AS branch_id,
                  sa.branch_code AS sa_branch_code,
                  sa.branch_name AS sa_branch_name,
                  s.department_id::text AS department_id,
                  COALESCE(sa.batch_id::text, s.batch_id::text) AS batch_id,
                  COALESCE(sa.batch_code, s.batch_cd) AS batch_cd,
                  s.admission_year::text AS admission_year
           FROM "${schema}".students s
           LEFT JOIN "${schema}".student_admissions sa ON sa.student_id::text = s.id::text
           ORDER BY s.id`,
        )
        .catch(() =>
          ds.query(`SELECT id, rollno, registration_no, name, course_cd, branch_id, department_id, batch_id, batch_cd, admission_year FROM "${schema}".students`).catch(() => []),
        ),
      this.resolveCourseScopedDepartment(ds, schema, rawBranchCd, courseCd),
      this.resolveCourseScopedBatch(ds, schema, rawBatchCd, courseCd),
    ]);

    const { branchCd, deptId, deptName } = deptRes;
    const { batchCd, batchUuid, batchYear } = batchRes;

    const subjectByCode = buildSubjectLookupMap(allSubjects, {
      courseCd,
      branchCd,
      deptId,
      semCd,
    });

    const studentResolver = createCohortStudentResolver(allStudents, {
      courseCd,
      branchCd,
      batchCd,
      batchUuid,
      batchYear,
      deptId,
      deptName,
    });

    // Parse dynamic column pairs starting at subjectStartCol (handles variable columns per Theory/Practical subject & custom renamed exam titles)
    let activeSubj: any = null;
    const markCols: Array<{ subj: any; examType: string; rawLabel: string; obtCol: number; totCol: number }> = [];
    const maxCols = Math.max(row1.length, row2.length, row3.length);

    for (let c = cols.subjectStartCol; c < maxCols; ) {
      const r1Val = String(row1[c] || '').trim();
      if (r1Val) {
        activeSubj = resolveSubjectFromExcelHeader(r1Val, subjectByCode);
      }
      const rawExamLabel = String(row2[c] || '').trim();
      const examType = this.normalizeExamTypeKey(rawExamLabel);
      const r3Left = String(row3[c] || '').trim().toLowerCase();
      const r3Right = String(row3[c + 1] || '').trim().toLowerCase();
      const looksLikeMarksPair =
        (!r3Left && !r3Right) ||
        ((r3Left.includes('obt') || r3Left === 'm') && (r3Right.includes('tot') || r3Right.includes('max')));

      if (!looksLikeMarksPair) {
        c += 1;
        continue;
      }

      if (activeSubj && examType) {
        markCols.push({ subj: activeSubj, examType, rawLabel: rawExamLabel, obtCol: c, totCol: c + 1 });
      }
      c += 2;
    }

    if (markCols.length === 0) {
      throw new BadRequestException('No valid Subject + Exam/Practical (OBT/Obt Marks & Total/Total Marks) columns found. Please use the downloaded Excel template.');
    }

    const userId = user?.id || user?.sub || null;
    const markedBy = userId && this.isUUID(userId) ? userId : null;

    let recordsSaved = 0;
    let recordsUnchanged = 0;
    const matchedStudents = new Set<string>();
    const unmatchedRegNos: string[] = [];
    const fallbackTotals = this.parseExamTotals(body?.examTotals);

    for (const mc of markCols) {
      for (const r of dataRows) {
        const regStr = String(r[cols.regCol] ?? '').trim();
        const rollStr = cols.rollCol >= 0 ? String(r[cols.rollCol] ?? '').trim() : '';
        const nameStr = String(r[cols.nameCol] ?? '').trim();
        const rawObt = String(r[mc.obtCol] ?? '').trim();
        const rawTot = String(r[mc.totCol] ?? '').trim();
        if (rawObt === '') continue;

        const obtVal = parseFloat(rawObt);
        const totVal = rawTot !== '' ? parseFloat(rawTot) : (fallbackTotals[mc.examType] || fallbackTotals[this.normalizeExamTypeKey(mc.rawLabel)] || 100);
        if (isNaN(obtVal) || isNaN(totVal) || totVal <= 0) continue;

        const st = studentResolver.resolve(regStr, nameStr, rollStr);
        if (!st) {
          const errId = regStr || rollStr;
          if (errId && !unmatchedRegNos.includes(errId)) unmatchedRegNos.push(errId);
          continue;
        }

        matchedStudents.add(st.id);
        const clampedObt = Math.min(Math.max(0, obtVal), totVal);

        const existing = await ds
          .query(
            `SELECT obt_marks, total_marks FROM "${schema}".exam_marks_bulk
             WHERE student_id = $1 AND subject_id = $2 AND exam_type = $3 AND COALESCE(sem_cd, '') = COALESCE($4, '')
             LIMIT 1`,
            [st.id, mc.subj.id, mc.examType, semCd],
          )
          .catch(() => []);

        if (
          existing[0] &&
          Number(existing[0].obt_marks) === clampedObt &&
          Number(existing[0].total_marks) === totVal
        ) {
          recordsUnchanged++;
          continue;
        }

        await ds.query(
          `INSERT INTO "${schema}".exam_marks_bulk (
             id, student_id, subject_id, subject_code, exam_type, obt_marks, total_marks,
             course_cd, branch_cd, batch_cd, sem_cd, sec_cd, marked_by, created_at, updated_at
           ) VALUES (
             gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW(), NOW()
           )
           ON CONFLICT (student_id, subject_id, exam_type, sem_cd)
           DO UPDATE SET
             obt_marks = EXCLUDED.obt_marks,
             total_marks = EXCLUDED.total_marks,
             course_cd = EXCLUDED.course_cd,
             branch_cd = EXCLUDED.branch_cd,
             batch_cd = EXCLUDED.batch_cd,
             sec_cd = EXCLUDED.sec_cd,
             marked_by = EXCLUDED.marked_by,
             updated_at = NOW()`,
          [
            st.id,
            mc.subj.id,
            mc.subj.code,
            mc.examType,
            clampedObt,
            totVal,
            courseCd || null,
            branchCd || null,
            batchCd || null,
            semCd,
            secCd,
            markedBy,
          ],
        );
        recordsSaved++;
      }
    }

    return {
      success: true,
      message:
        recordsSaved === 0 && recordsUnchanged > 0
          ? `No changes detected — ${recordsUnchanged} mark record(s) already match and were kept as-is.`
          : `Mark evaluation uploaded! ${recordsSaved} record(s) saved${recordsUnchanged > 0 ? `, ${recordsUnchanged} unchanged` : ''}.`,
      summary: {
        recordsSaved,
        recordsUnchanged,
        studentsMatched: matchedStudents.size,
        unmatchedRegNos,
        unmatchedRollNos: unmatchedRegNos,
      },
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // ROLE-SCOPED ASSESSMENT MARKS REPORT (ADMIN / CLERK / HOD / FACULTY / STUDENT)
  // ═══════════════════════════════════════════════════════════════════════════

  private computeGradeAndStatus(pct: number | null): { grade: string; status: 'PASS' | 'NEEDS_IMPROVEMENT' | 'PENDING' } {
    if (pct === null || isNaN(pct)) return { grade: '-', status: 'PENDING' };
    const grade =
      pct >= 90 ? 'O' :
        pct >= 80 ? 'A+' :
          pct >= 70 ? 'A' :
            pct >= 60 ? 'B+' :
              pct >= 50 ? 'B' :
                pct >= 40 ? 'P' : 'F';
    return {
      grade,
      status: pct >= 40 ? 'PASS' : 'NEEDS_IMPROVEMENT',
    };
  }

  private async buildMarksRoleScope(
    slug: string,
    schema: string,
    user: any,
    departments: any[],
    subjects: any[],
  ) {
    const rawRole = String(user?.role || '').trim().toUpperCase();
    const userSub = String(user?.sub || user?.userId || user?.id || '').trim();
    const empId = String(user?.emp_id || user?.empId || '').trim();
    const email = String(user?.email || '').trim();

    if (rawRole === 'STUDENT') {
      return { role: 'STUDENT', mode: 'STUDENT_SELF' as const, label: 'My Assessment Marks (Student Portal)' };
    }

    if (['SUPER_ADMIN', 'COLLEGE_ADMIN', 'ADMIN', 'DQAC', 'CLERK'].includes(rawRole)) {
      return {
        role: rawRole,
        mode: rawRole === 'CLERK' ? ('CLERK_COLLEGE' as const) : ('COLLEGE' as const),
        label: rawRole === 'CLERK' ? 'Clerk Verification Report (College Level)' : 'College-Wide Assessment Marks Report',
      };
    }

    const ds = this.tenantSchemaService.getDataSource();
    const deptById = new Map<string, any>();
    const branchCountByCourse = new Map<string, number>();
    for (const d of departments) {
      deptById.set(String(d.id).toLowerCase(), d);
      const c = String(d.course_cd || '').trim().toLowerCase();
      if (c) branchCountByCourse.set(c, (branchCountByCourse.get(c) || 0) + 1);
    }

    // Resolve tenant user + faculty profile cleanly
    const uRows = await ds
      .query(
        `SELECT id, email, role, assigned_roles, emp_id, department
         FROM "${schema}".users
         WHERE ($1 <> '' AND id::text = $1)
            OR ($2 <> '' AND LOWER(email) = LOWER($2))
            OR ($3 <> '' AND LOWER(COALESCE(emp_id, '')) = LOWER($3))
         LIMIT 1`,
        [userSub, email, empId],
      )
      .catch(() => []);
    const tenantUserId = String(uRows[0]?.id || userSub || '').trim();
    const resolvedEmpId = String(empId || uRows[0]?.emp_id || '').trim();

    const facRows = await ds
      .query(
        `SELECT id, user_id, emp_id, department_id, subject_id, name, designation
         FROM "${schema}".faculty
         WHERE ($1 <> '' AND (user_id::text = $1 OR id::text = $1))
            OR ($2 <> '' AND LOWER(emp_id) = LOWER($2))
            OR ($3 <> '' AND LOWER(COALESCE(email, '')) = LOWER($3))
         LIMIT 1`,
        [tenantUserId, resolvedEmpId, email],
      )
      .catch(() =>
        ds
          .query(
            `SELECT id, user_id, emp_id, department_id, subject_id, name, designation
             FROM "${schema}".faculty
             WHERE ($1 <> '' AND (user_id::text = $1 OR id::text = $1))
                OR ($2 <> '' AND LOWER(emp_id) = LOWER($2))
             LIMIT 1`,
            [tenantUserId, resolvedEmpId],
          )
          .catch(() => []),
      );
    const fac = facRows[0] || null;

    const allowedDeptIds = new Set<string>();
    const allowedBranchCodes = new Set<string>();
    const allowedCourseCds = new Set<string>();
    const allowedCourseBranchPairs = new Set<string>();
    const singleBranchCourseCds = new Set<string>();
    const assignedSubjectIds = new Set<string>();
    const assignedSubjectCodes = new Set<string>();
    const deptLabels = new Set<string>();

    const registerDept = (d: any) => {
      if (!d) return;
      if (d.id) allowedDeptIds.add(String(d.id).toLowerCase());
      if (d.name) deptLabels.add(String(d.name));
      const br = String(d.branch_cd || d.code || '').trim().toLowerCase();
      const cd = String(d.code || '').trim().toLowerCase();
      const crs = String(d.course_cd || '').trim().toLowerCase();
      if (br) allowedBranchCodes.add(br);
      if (cd) allowedBranchCodes.add(cd);
      if (crs) {
        allowedCourseCds.add(crs);
        if (br) allowedCourseBranchPairs.add(`${crs}::${br}`);
        if (cd) allowedCourseBranchPairs.add(`${crs}::${cd}`);
        if ((branchCountByCourse.get(crs) || 0) <= 1) {
          singleBranchCourseCds.add(crs);
        }
      }
    };

    if (rawRole === 'HOD' || rawRole === 'HEAD_OF_DEPARTMENT') {
      // 1. Direct hod_user_id department links
      const directIds = new Set([tenantUserId, userSub].filter(Boolean).map((x) => x.toLowerCase()));
      for (const d of departments) {
        if (d.hod_user_id && directIds.has(String(d.hod_user_id).toLowerCase())) {
          registerDept(d);
        }
      }

      // 2. Sister departments across the same discipline via resolveHodScope
      const hodScope = await this.resolveHodScope(slug, {
        userId: tenantUserId || userSub,
        empId: resolvedEmpId,
        user,
      });
      if (hodScope.isRestricted) {
        for (const id of hodScope.departmentIds) {
          const found = deptById.get(String(id).toLowerCase());
          if (found) registerDept(found);
          else allowedDeptIds.add(String(id).toLowerCase());
        }
      }

      // 3. Fallback: faculty.department_id
      if (allowedDeptIds.size === 0 && fac?.department_id) {
        registerDept(deptById.get(String(fac.department_id).toLowerCase()));
      }

      return {
        role: rawRole,
        mode: 'HOD_DEPARTMENT_COURSES' as const,
        label: deptLabels.size > 0
          ? `HOD Scope — All Subjects Across ${Array.from(deptLabels).slice(0, 3).join(', ')}${deptLabels.size > 3 ? ` +${deptLabels.size - 3}` : ''}`
          : 'HOD Scope — Department Courses & Subjects',
        warning: allowedDeptIds.size === 0 ? 'No departments are linked to this HOD account yet. Ask Admin to assign departments in HOD Linker.' : undefined,
        allowedDeptIds,
        allowedBranchCodes,
        allowedCourseCds,
        allowedCourseBranchPairs,
        singleBranchCourseCds,
        assignedSubjectIds,
        assignedSubjectCodes,
        userIdentifiers: new Set([tenantUserId, userSub].filter(Boolean).map((x) => x.toLowerCase())),
      };
    }

    // FACULTY: department-scoped + explicitly linked subjects + marks uploaded by this user
    if (fac?.department_id) {
      registerDept(deptById.get(String(fac.department_id).toLowerCase()));
    } else if (uRows[0]?.department || user?.department) {
      const target = String(uRows[0]?.department || user?.department || '').trim().toLowerCase();
      for (const d of departments) {
        const dn = String(d.name || '').toLowerCase();
        const dc = String(d.code || '').toLowerCase();
        if (target && (dn === target || dc === target || dn.includes(target) || target.includes(dn))) {
          registerDept(d);
        }
      }
    }

    if (fac?.subject_id) {
      assignedSubjectIds.add(String(fac.subject_id).toLowerCase());
    }

    const fsKeys = [fac?.id, fac?.emp_id, resolvedEmpId, tenantUserId, userSub].filter(Boolean).map((v) => String(v));
    if (fsKeys.length > 0) {
      const fsRows = await ds
        .query(
          `SELECT subject_id, course_cd, branch_cd FROM "${schema}".faculty_subjects
           WHERE faculty_id::text = ANY($1::text[]) AND COALESCE(is_active, true) = true`,
          [fsKeys],
        )
        .catch(() => []);
      for (const fs of fsRows) {
        if (fs.subject_id) {
          const sid = String(fs.subject_id).trim().toLowerCase();
          assignedSubjectIds.add(sid);
          assignedSubjectCodes.add(sid);
          const matchedSub = subjects.find((s: any) => String(s.id).toLowerCase() === sid || String(s.code).toLowerCase() === sid);
          if (matchedSub) {
            assignedSubjectIds.add(String(matchedSub.id).toLowerCase());
            if (matchedSub.code) assignedSubjectCodes.add(String(matchedSub.code).toLowerCase());
          }
        }
        const fBr = String(fs.branch_cd || '').trim().toLowerCase();
        const fCrs = String(fs.course_cd || '').trim().toLowerCase();
        if (fBr) allowedBranchCodes.add(fBr);
        if (fCrs && fBr) allowedCourseBranchPairs.add(`${fCrs}::${fBr}`);
      }
    }

    const hasScope = allowedDeptIds.size > 0 || allowedBranchCodes.size > 0 || assignedSubjectIds.size > 0;
    return {
      role: rawRole || 'FACULTY',
      mode: 'FACULTY_DEPARTMENT' as const,
      label: deptLabels.size > 0
        ? `Faculty Department Scope — ${Array.from(deptLabels).join(', ')}`
        : 'Faculty Department & Assigned Subjects Scope',
      warning: !hasScope ? 'No department or teaching subjects are assigned to your faculty profile yet.' : undefined,
      allowedDeptIds,
      allowedBranchCodes,
      allowedCourseCds,
      allowedCourseBranchPairs,
      singleBranchCourseCds,
      assignedSubjectIds,
      assignedSubjectCodes,
      userIdentifiers: new Set([tenantUserId, userSub].filter(Boolean).map((x) => x.toLowerCase())),
    };
  }

  private rowMatchesScopedAccess(row: any, scope: any): boolean {
    if (scope.mode === 'COLLEGE' || scope.mode === 'CLERK_COLLEGE') return true;
    if (scope.mode === 'STUDENT_SELF') return true;

    const subId = String(row.subject_id || '').trim().toLowerCase();
    const subCode = String(row.subject_code || row.sub_code || '').trim().toLowerCase();
    const subDept = String(row.sub_department_id || row.department_id || '').trim().toLowerCase();
    const markedBy = String(row.marked_by || '').trim().toLowerCase();

    if (markedBy && scope.userIdentifiers?.has(markedBy)) return true;
    if (subId && scope.assignedSubjectIds?.has(subId)) return true;
    if (subCode && scope.assignedSubjectCodes?.has(subCode)) return true;
    if (subDept && scope.allowedDeptIds?.has(subDept)) return true;

    const rCrs = String(row.course_cd || row.sub_course_cd || '').trim().toLowerCase();
    const rBr = String(row.branch_cd || row.sub_branch_cd || '').trim().toLowerCase();
    const stDept = String(row.st_department_id || '').trim().toLowerCase();
    const stBr = String(row.st_branch_id || row.sa_branch_code || '').trim().toLowerCase();

    if (rCrs && rBr && scope.allowedCourseBranchPairs?.has(`${rCrs}::${rBr}`)) return true;
    if (rCrs && stBr && scope.allowedCourseBranchPairs?.has(`${rCrs}::${stBr}`)) return true;
    if (stDept && scope.allowedDeptIds?.has(stDept)) return true;

    // For multi-branch courses, require exact branch match when both course & branch exist;
    // for HOD single-branch courses linked directly to HOD, allow whole course subjects
    if (scope.mode === 'HOD_DEPARTMENT_COURSES' && rCrs && scope.singleBranchCourseCds?.has(rCrs)) {
      return true;
    }

    if (!rCrs && rBr && scope.allowedBranchCodes?.has(rBr)) return true;
    if (rBr && scope.allowedBranchCodes?.has(rBr) && (!rCrs || scope.allowedCourseCds?.has(rCrs))) return true;

    return false;
  }

  async getExcelMarksReport(tenantSlug: string, query: any = {}, user?: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    const schema = `tenant_${slug}`;
    const ds = this.tenantSchemaService.getDataSource();

    const schemaExists = await ds
      .query(`SELECT 1 FROM information_schema.schemata WHERE schema_name = $1 LIMIT 1`, [schema])
      .catch(() => []);
    if (schemaExists.length === 0) {
      const reqCode = String(query?.collegeCode || query?.colgCd || slug);
      return {
        success: true,
        college: { id: reqCode, code: reqCode, colg_cd: reqCode, slug, name: slug.toUpperCase() },
        scope: {
          mode: 'COLLEGE',
          role: String(user?.role || 'ADMIN').toUpperCase(),
          label: 'College Marks Scope',
        },
        studentView: false,
        clientFilterReady: true,
        examTypes: ['UT', 'MID'],
        subjects: [],
        students: [],
        subjectAnalytics: [],
        filterOptions: {
          colleges: [],
          courses: [],
          branches: [],
          batches: [],
          batchOptions: [],
          semesters: [],
          sections: [],
          subjects: [],
          filterCombos: [],
        },
        kpis: { totalStudents: 0, totalEntries: 0, subjectsEvaluated: 0, avgPct: null, passRate: '0%', highestPct: null },
      };
    }

    await Promise.all([
      this.ensureExamMarksTable(slug),
      this.ensurePaperModeColumn(slug),
    ]);

    const [tenantRows, collegeRows, courses, departments, batches, phases, sections, subjects] = await Promise.all([
      ds.query(`SELECT code, slug, name FROM public.tenants WHERE LOWER(slug) = $1 LIMIT 1`, [slug.toLowerCase()]).catch(() => []),
      ds
        .query(
          `SELECT id, code, colg_cd, name, slug FROM "${schema}".colleges
           WHERE COALESCE(is_active, true) = true
           ORDER BY (CASE WHEN COALESCE(code, colg_cd) ~ '^[0-9]{1,9}$' THEN COALESCE(code, colg_cd)::int ELSE NULL END) ASC NULLS LAST, name ASC`,
        )
        .catch(() => []),
      ds
        .query(`SELECT id, course_cd, code, name, duration_years, academic_system FROM "${schema}".courses WHERE COALESCE(is_active, true) = true ORDER BY name ASC`)
        .catch(() =>
          ds.query(`SELECT id, course_cd, code, name FROM "${schema}".courses WHERE COALESCE(is_active, true) = true ORDER BY name ASC`).catch(() => []),
        ),
      ds
        .query(`SELECT id, code, branch_cd, course_cd, name, type, hod_user_id FROM "${schema}".departments WHERE COALESCE(is_active, true) = true ORDER BY name ASC`)
        .catch(() =>
          ds.query(`SELECT id, code, branch_cd, course_cd, name, hod_user_id FROM "${schema}".departments WHERE COALESCE(is_active, true) = true ORDER BY name ASC`).catch(() => []),
        ),
      ds
        .query(`SELECT id, code, batch_cd, year, name, course_cd, department_id FROM "${schema}".batches WHERE COALESCE(is_active, true) = true ORDER BY year DESC NULLS LAST`)
        .catch(() =>
          ds
            .query(`SELECT id, code, batch_cd, year, name, course_cd FROM "${schema}".batches WHERE COALESCE(is_active, true) = true ORDER BY year DESC NULLS LAST`)
            .catch(() =>
              ds
                .query(`SELECT id, code, batch_cd, year, course_cd FROM "${schema}".batches WHERE COALESCE(is_active, true) = true ORDER BY year DESC NULLS LAST`)
                .catch(() => ds.query(`SELECT id, code, year, course_cd FROM "${schema}".batches`).catch(() => [])),
            ),
        ),
      ds
        .query(
          `SELECT id, name, phase_order, course_cd, branch_cd, branch_id, academic_system
           FROM "${schema}".professional_phases
           WHERE COALESCE(is_active, true) = true
           ORDER BY phase_order ASC`,
        )
        .catch(() => []),
      ds
        .query(
          `SELECT id, code, name, course_id, department_id, batch_id, semester
           FROM "${schema}".sections
           WHERE COALESCE(is_active, true) = true
           ORDER BY (CASE WHEN code ~ '^[0-9]+$' THEN code::int ELSE 999 END) ASC, code ASC, name ASC`,
        )
        .catch(() =>
          ds.query(`SELECT id, code, name, batch_id, semester FROM "${schema}".sections WHERE COALESCE(is_active, true) = true ORDER BY code ASC, name ASC`).catch(() => []),
        ),
      ds
        .query(`SELECT id, code, name, sub_addinfo, course_cd, branch_cd, department_id, batch_id, batch_cd, semester, sem_cd FROM "${schema}".subjects WHERE COALESCE(is_active, true) = true ORDER BY code ASC`)
        .catch(() =>
          ds
            .query(`SELECT id, code, name, sub_addinfo, course_cd, branch_cd, department_id, batch_id, semester FROM "${schema}".subjects WHERE COALESCE(is_active, true) = true ORDER BY code ASC`)
            .catch(() =>
              ds
                .query(`SELECT id, code, name, course_cd, branch_cd, department_id, semester FROM "${schema}".subjects WHERE COALESCE(is_active, true) = true ORDER BY code ASC`)
                .catch(() =>
                  ds.query(`SELECT id, code, name, course_cd, branch_cd, department_id FROM "${schema}".subjects WHERE COALESCE(is_active, true) = true ORDER BY code ASC`).catch(() => []),
                ),
            ),
        ),
    ]);

    const isSrmsSlug = slug.toLowerCase().includes('srms');
    const filteredCollegeRows = (collegeRows || []).filter((r: any) => {
      const nameLower = String(r.name || '').toLowerCase();
      const slugLower = String(r.slug || '').toLowerCase();
      const cd = String(r.code || r.colg_cd || '').trim();
      if (isSrmsSlug) {
        return slugLower.includes('srms') || nameLower.includes('srms') || nameLower.includes('shri ram murti') || ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14'].includes(cd);
      }
      return !slugLower.includes('srms') && !nameLower.includes('srms') && !nameLower.includes('shri ram murti');
    });

    const baseCollegeCode = String(tenantRows[0]?.code || slug);
    const baseCollegeName = String(tenantRows[0]?.name || slug.toUpperCase());
    const collegeOpts = (filteredCollegeRows.length > 0
      ? filteredCollegeRows
      : [{ id: baseCollegeCode, code: baseCollegeCode, colg_cd: baseCollegeCode, name: baseCollegeName, slug }]
    ).map((c: any) => {
      const code = String(c.colg_cd || c.code || c.slug || c.id).trim();
      const cSlug = String(c.slug || slug).trim();
      return {
        id: String(c.id || code),
        code,
        colg_cd: code,
        slug: cSlug,
        name: String(c.name || cSlug.toUpperCase()),
      };
    });

    const reqColCode = String(query?.collegeCode || query?.colgCd || '').trim().toLowerCase();
    const matchedCollege =
      (reqColCode
        ? collegeOpts.find((c: any) => c.code.toLowerCase() === reqColCode || c.slug.toLowerCase() === reqColCode || c.id.toLowerCase() === reqColCode)
        : null) ||
      collegeOpts.find((c: any) => c.slug.toLowerCase() === slug.toLowerCase()) ||
      collegeOpts[0];

    const collegeInfo = {
      id: matchedCollege?.id || baseCollegeCode,
      code: matchedCollege?.code || baseCollegeCode,
      colg_cd: matchedCollege?.colg_cd || baseCollegeCode,
      slug,
      name: matchedCollege?.name || baseCollegeName,
    };

    const scope = await this.buildMarksRoleScope(slug, schema, user, departments, subjects);
    const allAllowedExams = ['UT', 'MID', '1ST SESSIONAL', '2ND SESSIONAL', 'PREU', 'EXTU', 'INT', 'EXT'];
    const requestedExams = query?.exams
      ? this.parseExamTypes(query.exams)
      : allAllowedExams;

    // ─── CASE 1: STUDENT SELF-SERVICE REPORT ──────────────────────────────
    if (scope.mode === 'STUDENT_SELF') {
      const userSub = String(user?.sub || user?.userId || user?.id || '').trim();
      const userEmail = String(user?.email || '').trim();

      const stuRows = await ds
        .query(
          `SELECT DISTINCT ON (s.id)
                  s.id, s.rollno, s.registration_no, s.name, s.course_cd, s.batch_cd, s.department_id, s.branch_id,
                  COALESCE(sa.course_code, c.name, s.course_cd) AS course_name,
                  COALESCE(sa.branch_name, d.name) AS branch_name,
                  COALESCE(sa.batch_code, s.batch_cd, s.admission_year::text) AS batch_name
           FROM "${schema}".students s
           LEFT JOIN "${schema}".users u ON u.id::text = s.user_id::text
           LEFT JOIN "${schema}".student_admissions sa ON sa.student_id::text = s.id::text
           LEFT JOIN "${schema}".departments d ON d.id::text = s.department_id::text
           LEFT JOIN "${schema}".courses c ON (c.course_cd::text = s.course_cd::text OR c.code::text = s.course_cd::text)
           WHERE ($1 <> '' AND (s.user_id::text = $1 OR s.id::text = $1 OR LOWER(COALESCE(s.rollno, '')) = LOWER($1) OR LOWER(COALESCE(s.registration_no, '')) = LOWER($1)))
              OR ($2 <> '' AND LOWER(COALESCE(u.email, '')) = LOWER($2))
           LIMIT 1`,
          [userSub, userEmail],
        )
        .catch(() => []);

      const st = stuRows[0] || null;
      if (!st) {
        return {
          success: true,
          college: collegeInfo,
          scope: {
            mode: scope.mode,
            role: scope.role,
            label: scope.label,
            warning: 'Could not resolve your student academic profile in this college.',
          },
          studentView: true,
          studentInfo: null,
          examTypes: [],
          subjects: [],
          students: [],
          studentSubjects: [],
          subjectAnalytics: [],
          filterOptions: { colleges: collegeOpts, courses: [], branches: [], batches: [], batchOptions: [], semesters: [], semesterOptions: [], sections: [], sectionOptions: [], subjects: [], filterCombos: [] },
          kpis: { totalStudents: 0, totalEntries: 0, subjectsEvaluated: 0, avgPct: null, passRate: '0%', highestPct: null },
        };
      }

      const bulkStudentMarks = await ds
        .query(
          `SELECT m.id, m.student_id::text AS student_id, m.subject_id::text AS subject_id,
                  COALESCE(NULLIF(sub.code, ''), m.subject_code, m.subject_id::text) AS subject_code,
                  COALESCE(NULLIF(sub.sub_addinfo, ''), '') AS subject_addinfo,
                  COALESCE(sub.name, m.subject_code, 'Subject') AS subject_name,
                  m.exam_type, m.obt_marks, m.total_marks,
                  COALESCE(m.sem_cd, sub.semester::text, '1') AS sem_cd,
                  m.sec_cd, m.course_cd, m.branch_cd, m.batch_cd, m.updated_at
           FROM "${schema}".exam_marks_bulk m
           LEFT JOIN "${schema}".subjects sub ON sub.id::text = m.subject_id::text
           WHERE m.student_id::text = $1
           ORDER BY COALESCE(m.sem_cd, '1') ASC, COALESCE(sub.code, m.subject_code) ASC, m.exam_type ASC`,
          [String(st.id)],
        )
        .catch(() => []);
      const syncedStudentPaperMarks = await this.fetchSyncedPaperResultsForMarksReport(slug, String(st.id));
      const rawStudentMarks = this.mergeSyncedPaperRows(bulkStudentMarks, syncedStudentPaperMarks);

      const semFilter = String(query?.semester || '').replace(/\D/g, '').trim();
      const searchFilter = String(query?.search || '').trim().toLowerCase();
      const availableSems = Array.from(new Set(rawStudentMarks.map((r: any) => String(r.sem_cd || '1').replace(/\D/g, '') || '1'))).sort((a, b) => Number(a) - Number(b));
      const availableExams = this.sortExamTypesCanonical(
        rawStudentMarks.map((r: any) => String(r.exam_type || '').toUpperCase()),
      );

      const filteredRows = rawStudentMarks.filter((r: any) => {
        const sNum = String(r.sem_cd || '1').replace(/\D/g, '') || '1';
        if (semFilter && semFilter !== 'ALL' && sNum !== semFilter) return false;
        const ex = String(r.exam_type || '').toUpperCase();
        if (query?.exams && !requestedExams.includes(ex)) return false;
        if (searchFilter) {
          const hay = `${r.subject_code} ${r.subject_addinfo || ''} ${r.subject_name} ${ex}`.toLowerCase();
          if (!hay.includes(searchFilter)) return false;
        }
        return true;
      });

      // Group student's marks by Subject + Semester
      const subjMap = new Map<string, any>();
      for (const r of filteredRows) {
        const sNum = String(r.sem_cd || '1').replace(/\D/g, '') || '1';
        const key = `${r.subject_id}::${sNum}`;
        if (!subjMap.has(key)) {
          subjMap.set(key, {
            subject_id: r.subject_id,
            subject_code: r.subject_code,
            sub_addinfo: cleanSubjectAddInfo(r.subject_addinfo, r.subject_code) || undefined,
            subject_name: r.subject_name,
            sem_cd: sNum,
            exams: {} as Record<string, { obt: number; total: number; pct: number | null; updated_at: string }>,
            total_obt: 0,
            total_max: 0,
            updated_at: r.updated_at,
          });
        }
        const entry = subjMap.get(key)!;
        const ex = String(r.exam_type || '').toUpperCase();
        const obt = Number(r.obt_marks || 0);
        const tot = Number(r.total_marks || 0);
        entry.exams[ex] = {
          obt,
          total: tot,
          pct: tot > 0 ? Number(((obt / tot) * 100).toFixed(1)) : null,
          updated_at: r.updated_at,
        };
        entry.total_obt += obt;
        entry.total_max += tot;
      }

      const studentSubjects = Array.from(subjMap.values()).map((s) => {
        const pct = s.total_max > 0 ? Number(((s.total_obt / s.total_max) * 100).toFixed(1)) : null;
        const { grade, status } = this.computeGradeAndStatus(pct);
        return { ...s, percentage: pct, grade, status };
      });

      const grandObt = studentSubjects.reduce((acc, s) => acc + s.total_obt, 0);
      const grandMax = studentSubjects.reduce((acc, s) => acc + s.total_max, 0);
      const overallPct = grandMax > 0 ? Number(((grandObt / grandMax) * 100).toFixed(1)) : null;
      const passedSubj = studentSubjects.filter((s) => s.status === 'PASS').length;
      const highestPct = studentSubjects.length > 0
        ? Math.max(...studentSubjects.map((s) => s.percentage ?? 0))
        : null;

      return {
        success: true,
        college: collegeInfo,
        scope: {
          mode: scope.mode,
          role: scope.role,
          label: scope.label,
        },
        studentView: true,
        studentInfo: {
          id: st.id,
          name: st.name,
          reg_no: resolvePrimaryRegNo(st),
          roll_no: resolveStudentRollNo(st),
          registration_no: st.registration_no || '',
          university_roll_no: resolveStudentRollNo(st),
          course_name: st.course_name || st.course_cd || '',
          branch_name: st.branch_name || '',
          batch_name: st.batch_name || st.batch_cd || '',
        },
        examTypes: availableExams.length > 0 ? availableExams : ['UT', 'MID', 'PREU', 'EXTU'],
        subjects: studentSubjects.map((s) => ({
          id: s.subject_id,
          code: s.subject_code,
          sub_addinfo: s.sub_addinfo,
          name: s.subject_name,
        })),
        studentSubjects,
        students: [
          {
            sl_no: 1,
            id: st.id,
            reg_no: resolvePrimaryRegNo(st),
            roll_no: resolveStudentRollNo(st),
            registration_no: st.registration_no || '',
            university_roll_no: resolveStudentRollNo(st),
            student_name: st.name,
            colg_cd: collegeInfo.code,
            course_cd: st.course_cd || st.course_name || '',
            branch_cd: st.branch_name || '',
            batch_cd: st.batch_cd || '',
            sem_cd: semFilter || (availableSems[0] || '1'),
            sec_cd: 'SELF',
            marks: studentSubjects.reduce((acc, s) => {
              acc[s.subject_id] = s.exams;
              return acc;
            }, {} as Record<string, any>),
            total_obt: grandObt,
            total_max: grandMax,
            overall_pct: overallPct,
          },
        ],
        subjectAnalytics: [],
        filterOptions: {
          colleges: collegeOpts,
          courses: [],
          branches: [],
          batches: [],
          batchOptions: [],
          semesters: availableSems.map((s) => ({ code: s, name: `Semester ${s}` })),
          semesterOptions: availableSems.map((s) => ({ code: s, name: `Semester ${s}`, course_cd: '', branch_cd: '', branch_id: '' })),
          sections: [],
          sectionOptions: [],
          subjects: studentSubjects.map((s) => ({
            id: s.subject_id,
            code: s.subject_code,
            sub_addinfo: s.sub_addinfo,
            name: s.subject_name,
          })),
          filterCombos: [],
        },
        kpis: {
          totalStudents: 1,
          totalEntries: filteredRows.length,
          subjectsEvaluated: studentSubjects.length,
          avgPct: overallPct,
          totalObt: grandObt,
          totalMax: grandMax,
          passRate: studentSubjects.length > 0 ? `${Math.round((passedSubj / studentSubjects.length) * 100)}%` : '0%',
          highestPct,
        },
      };
    }

    // ─── CASE 2: ADMIN / CLERK / HOD / FACULTY REPORT ─────────────────────
    const rawMarkRows = await ds
      .query(
        `SELECT m.id, m.student_id::text AS student_id, m.subject_id::text AS subject_id,
                COALESCE(NULLIF(sub.code, ''), m.subject_code, m.subject_id::text) AS subject_code,
                COALESCE(NULLIF(sub.sub_addinfo, ''), '') AS subject_addinfo,
                COALESCE(sub.name, m.subject_code, 'Subject') AS subject_name,
                sub.department_id::text AS sub_department_id,
                sub.course_cd AS sub_course_cd,
                sub.branch_cd AS sub_branch_cd,
                sub.semester AS sub_semester,
                m.exam_type, m.obt_marks, m.total_marks,
                COALESCE(NULLIF(m.course_cd, ''), sub.course_cd, st.course_cd, sa.course_code, '') AS course_cd,
                COALESCE(NULLIF(m.branch_cd, ''), sub.branch_cd, sa.branch_code, '') AS branch_cd,
                COALESCE(NULLIF(m.batch_cd, ''), st.batch_cd, sa.batch_code, st.admission_year::text, '') AS batch_cd,
                COALESCE(NULLIF(m.sem_cd, ''), sub.semester::text, '1') AS sem_cd,
                COALESCE(NULLIF(NULLIF(m.sec_cd, ''), 'ALL'), sec.code, sec.name, 'ALL') AS sec_cd,
                m.marked_by::text AS marked_by, m.updated_at,
                st.rollno, st.registration_no, st.name AS student_name,
                st.department_id::text AS st_department_id,
                COALESCE(sa.branch_id::text, st.branch_id::text) AS st_branch_id,
                sa.branch_code AS sa_branch_code,
                sa.branch_name AS sa_branch_name,
                COALESCE(sa.batch_id::text, st.batch_id::text) AS st_batch_id,
                st.section_id::text AS st_section_id,
                sec.code AS st_section_code,
                sec.name AS st_section_name
         FROM "${schema}".exam_marks_bulk m
         JOIN "${schema}".students st ON st.id::text = m.student_id::text
         LEFT JOIN "${schema}".subjects sub ON sub.id::text = m.subject_id::text
         LEFT JOIN "${schema}".sections sec ON sec.id::text = st.section_id::text
         LEFT JOIN (
           SELECT DISTINCT ON (student_id::text)
                  student_id::text AS student_id_txt,
                  course_code, branch_id, branch_code, branch_name, batch_id, batch_code
           FROM "${schema}".student_admissions
           ORDER BY student_id::text
         ) sa ON sa.student_id_txt = st.id::text
         WHERE COALESCE(st.is_active, true) = true`,
      )
      .catch(() =>
        ds
          .query(
            `SELECT m.id, m.student_id::text AS student_id, m.subject_id::text AS subject_id,
                    COALESCE(NULLIF(sub.code, ''), m.subject_code, m.subject_id::text) AS subject_code,
                    COALESCE(NULLIF(sub.sub_addinfo, ''), '') AS subject_addinfo,
                    COALESCE(sub.name, m.subject_code, 'Subject') AS subject_name,
                    sub.department_id::text AS sub_department_id,
                    sub.course_cd AS sub_course_cd,
                    sub.branch_cd AS sub_branch_cd,
                    sub.semester AS sub_semester,
                    m.exam_type, m.obt_marks, m.total_marks,
                    COALESCE(NULLIF(m.course_cd, ''), sub.course_cd, st.course_cd, '') AS course_cd,
                    COALESCE(NULLIF(m.branch_cd, ''), sub.branch_cd, '') AS branch_cd,
                    COALESCE(NULLIF(m.batch_cd, ''), st.batch_cd, st.admission_year::text, '') AS batch_cd,
                    COALESCE(NULLIF(m.sem_cd, ''), sub.semester::text, '1') AS sem_cd,
                    COALESCE(NULLIF(m.sec_cd, ''), 'ALL') AS sec_cd,
                    m.marked_by::text AS marked_by, m.updated_at,
                    st.rollno, st.registration_no, st.name AS student_name,
                    st.department_id::text AS st_department_id,
                    st.branch_id::text AS st_branch_id,
                    '' AS sa_branch_code,
                    '' AS sa_branch_name,
                    st.batch_id::text AS st_batch_id,
                    '' AS st_section_id,
                    '' AS st_section_code,
                    '' AS st_section_name
             FROM "${schema}".exam_marks_bulk m
             JOIN "${schema}".students st ON st.id::text = m.student_id::text
             LEFT JOIN "${schema}".subjects sub ON sub.id::text = m.subject_id::text
             WHERE COALESCE(st.is_active, true) = true`,
          )
          .catch(() => []),
      );

    // Strictly enforce server-side role scope BEFORE computing data
    const syncedPaperMarkRows = await this.fetchSyncedPaperResultsForMarksReport(slug);
    const mergedRawMarkRows = this.mergeSyncedPaperRows(rawMarkRows, syncedPaperMarkRows);
    const scopedRows = mergedRawMarkRows.filter((row: any) => this.rowMatchesScopedAccess(row, scope));
    const isRestrictedScope = scope.mode === 'HOD_DEPARTMENT_COURSES' || scope.mode === 'FACULTY_DEPARTMENT';

    // Build Master lookup maps (disambiguated by course_cd so branch_cd='1' never collides across courses!)
    const courseById = new Map<string, any>();
    const courseNameByCode = new Map<string, string>();
    for (const c of courses) {
      const code = String(c.course_cd || c.code || '').trim();
      if (c.id) courseById.set(String(c.id).toLowerCase(), c);
      if (code) courseNameByCode.set(code.toLowerCase(), String(c.name || code));
    }

    const deptById = new Map<string, any>();
    const branchNameByCourseAndCode = new Map<string, string>();
    const branchNameByCode = new Map<string, string>();
    for (const d of departments) {
      if (d.id) deptById.set(String(d.id).toLowerCase(), d);
      const bCode = String(d.branch_cd || d.code || '').trim();
      const dCrs = String(d.course_cd || '').trim().toLowerCase();
      if (bCode) {
        if (dCrs) branchNameByCourseAndCode.set(`${dCrs}::${bCode.toLowerCase()}`, String(d.name || bCode));
        if (!branchNameByCode.has(bCode.toLowerCase())) branchNameByCode.set(bCode.toLowerCase(), String(d.name || bCode));
      }
    }

    const batchById = new Map<string, any>();
    const batchLookupByCourseAndVal = new Map<string, any>();
    const batchLookupByVal = new Map<string, any>();
    for (const b of batches) {
      if (b.id) batchById.set(String(b.id).toLowerCase(), b);
      const bCourse = String(b.course_cd || '').trim().toLowerCase();
      const keys = [b.id, b.code, b.batch_cd, b.year].filter(Boolean).map((v: any) => String(v).trim().toLowerCase());
      for (const k of keys) {
        if (bCourse) batchLookupByCourseAndVal.set(`${bCourse}::${k}`, b);
        if (!batchLookupByVal.has(k)) batchLookupByVal.set(k, b);
      }
    }
    const resolveBatchMeta = (rowCourseCd: string, rawBatchVal: string, stBatchId?: string) => {
      const crsLow = String(rowCourseCd || '').trim().toLowerCase();
      const candidates = [rawBatchVal, stBatchId].filter(Boolean).map((v) => String(v).trim().toLowerCase());
      let matchedB: any = null;
      for (const k of candidates) {
        if (crsLow && batchLookupByCourseAndVal.has(`${crsLow}::${k}`)) {
          matchedB = batchLookupByCourseAndVal.get(`${crsLow}::${k}`);
          break;
        }
      }
      if (!matchedB) {
        for (const k of candidates) {
          if (batchLookupByVal.has(k)) {
            matchedB = batchLookupByVal.get(k);
            break;
          }
        }
      }
      const rawCode = String(rawBatchVal || '').trim();
      const code = String(matchedB?.batch_cd || matchedB?.code || rawCode).trim();
      const year = matchedB?.year ? String(matchedB.year) : '';
      const friendlyName = matchedB?.name
        ? (code && !String(matchedB.name).includes(`(${code})`) ? `${matchedB.name} (${code})` : String(matchedB.name))
        : year
          ? (code && code !== year ? `Batch ${year} (${code})` : `Batch ${year}`)
          : `Batch ${code}`;
      const aliases = Array.from(
        new Set([rawCode, stBatchId, matchedB?.id, matchedB?.code, matchedB?.batch_cd, year].filter(Boolean).map((x) => String(x).trim())),
      );
      return { id: String(matchedB?.id || code), code, name: friendlyName, year, department_id: String(matchedB?.department_id || ''), aliases };
    };

    const courseOptMap = new Map<string, { id: string; code: string; name: string; duration_years?: number; academic_system?: string }>();
    const branchOptMap = new Map<string, { id: string; code: string; name: string; course_cd: string; department_id?: string }>();
    const batchOptSet = new Set<string>();
    const batchOptionMap = new Map<string, { id: string; code: string; name: string; year: string; course_cd: string; branch_cd: string; department_id: string; aliases: string[] }>();
    const semOptSet = new Set<string>();
    const semesterOptionMap = new Map<string, { code: string; name: string; course_cd: string; branch_cd: string; branch_id: string }>();
    const secOptSet = new Set<string>();
    const sectionOptionMap = new Map<string, { id: string; code: string; name: string; course_id: string; course_cd: string; department_id: string; branch_cd: string; batch_id: string; batch_cd: string; semester: string }>();
    const subjOptMap = new Map<string, { id: string; code: string; sub_addinfo?: string; name: string; course_cd: string; branch_cd: string; department_id: string; batch_id: string; batch_cd: string; sem_cd: string }>();
    const comboMap = new Map<string, { colg_cd: string; course_cd: string; branch_cd: string; batch_cd: string; sem_cd: string; subject_id: string }>();

    // 1. Seed filterOptions directly from College MASTERS (courses, branches, batches, semesters, sections, subjects)
    for (const c of courses) {
      const code = String(c.course_cd || c.code || '').trim();
      if (!code) continue;
      if (isRestrictedScope && scope.allowedCourseCds?.size > 0 && !scope.allowedCourseCds.has(code.toLowerCase())) continue;
      const cKey = code.toLowerCase();
      if (!courseOptMap.has(cKey)) {
        courseOptMap.set(cKey, {
          id: String(c.id || code),
          code,
          name: String(c.name || code),
          duration_years: c.duration_years ? Number(c.duration_years) : undefined,
          academic_system: c.academic_system || undefined,
        });
      }
    }

    for (const d of departments) {
      const dType = String(d.type || '').trim().toUpperCase();
      const bCode = String(d.branch_cd || d.code || '').trim();
      const dCrs = String(d.course_cd || '').trim();
      if (!bCode) continue;
      if (dType && dType !== 'ACADEMIC' && !dCrs && !d.branch_cd) continue;
      if (isRestrictedScope) {
        const dIdLow = String(d.id || '').toLowerCase();
        const bLow = bCode.toLowerCase();
        const cLow = dCrs.toLowerCase();
        const deptOk =
          (dIdLow && scope.allowedDeptIds?.has(dIdLow)) ||
          (cLow && bLow && scope.allowedCourseBranchPairs?.has(`${cLow}::${bLow}`)) ||
          (bLow && scope.allowedBranchCodes?.has(bLow) && (!cLow || scope.allowedCourseCds?.has(cLow)));
        if (!deptOk) continue;
      }
      const key = `${dCrs.toLowerCase()}::${bCode.toLowerCase()}::${String(d.name || bCode).trim().toLowerCase()}`;
      if (!branchOptMap.has(key)) {
        branchOptMap.set(key, {
          id: String(d.id || `${dCrs}-${bCode}`),
          code: bCode,
          name: String(d.name || bCode),
          course_cd: dCrs,
          department_id: String(d.id || ''),
        });
      }
    }

    for (const b of batches) {
      const bCrs = String(b.course_cd || '').trim();
      const bMeta = resolveBatchMeta(bCrs, String(b.batch_cd || b.code || b.year || b.id || ''), String(b.id || ''));
      if (!bMeta.code) continue;
      if (isRestrictedScope && bCrs && scope.allowedCourseCds?.size > 0 && !scope.allowedCourseCds.has(bCrs.toLowerCase())) continue;
      const linkedDept = b.department_id ? deptById.get(String(b.department_id).toLowerCase()) : null;
      const bBranchCd = String(linkedDept?.branch_cd || linkedDept?.code || '').trim();
      batchOptSet.add(bMeta.code);
      const key = `${bCrs.toLowerCase()}::${bBranchCd.toLowerCase()}::${bMeta.code.toLowerCase()}`;
      if (!batchOptionMap.has(key)) {
        batchOptionMap.set(key, {
          id: bMeta.id,
          code: bMeta.code,
          name: bMeta.name,
          year: bMeta.year,
          course_cd: bCrs,
          branch_cd: bBranchCd,
          department_id: String(b.department_id || ''),
          aliases: bMeta.aliases,
        });
      }
    }

    for (const p of phases) {
      const semNum = String(p.phase_order || p.name || '').replace(/\D/g, '').trim();
      if (!semNum) continue;
      const pCrs = String(p.course_cd || '').trim();
      const pBr = String(p.branch_cd || '').trim();
      const pBrId = String(p.branch_id || '').trim();
      semOptSet.add(semNum);
      const key = `${pCrs.toLowerCase()}::${pBr.toLowerCase()}::${semNum}`;
      if (!semesterOptionMap.has(key)) {
        semesterOptionMap.set(key, {
          code: semNum,
          name: String(p.name || `Semester ${semNum}`),
          course_cd: pCrs,
          branch_cd: pBr,
          branch_id: pBrId,
        });
      }
    }
    if (semOptSet.size === 0) {
      for (let n = 1; n <= 8; n++) semOptSet.add(String(n));
    }

    for (const sec of sections) {
      const sCode = String(sec.code || sec.name || sec.id || '').trim();
      const sName = String(sec.name || (sCode ? `Section ${sCode}` : '')).trim();
      if (!sCode) continue;
      const linkedCourse = sec.course_id ? courseById.get(String(sec.course_id).toLowerCase()) : null;
      const linkedDept = sec.department_id ? deptById.get(String(sec.department_id).toLowerCase()) : null;
      const linkedBatch = sec.batch_id ? batchById.get(String(sec.batch_id).toLowerCase()) : null;
      const secCourseCd = String(linkedCourse?.course_cd || linkedCourse?.code || linkedBatch?.course_cd || '').trim();
      const secBranchCd = String(linkedDept?.branch_cd || linkedDept?.code || '').trim();
      const secBatchCd = String(linkedBatch?.batch_cd || linkedBatch?.code || linkedBatch?.year || '').trim();
      const secSem = String(sec.semester || '').replace(/\D/g, '').trim();
      secOptSet.add(sCode);
      const secKey = String(sec.id || `${secCourseCd}::${secBranchCd}::${secBatchCd}::${secSem}::${sCode}`);
      if (!sectionOptionMap.has(secKey)) {
        sectionOptionMap.set(secKey, {
          id: String(sec.id || sCode),
          code: sCode,
          name: sName,
          course_id: String(sec.course_id || ''),
          course_cd: secCourseCd,
          department_id: String(sec.department_id || ''),
          branch_cd: secBranchCd,
          batch_id: String(sec.batch_id || ''),
          batch_cd: secBatchCd,
          semester: secSem,
        });
      }
    }

    for (const sub of subjects) {
      const sid = String(sub.id || '');
      if (!sid) continue;
      const subDept = sub.department_id ? deptById.get(String(sub.department_id).toLowerCase()) : null;
      const subBatch = sub.batch_id ? batchById.get(String(sub.batch_id).toLowerCase()) : null;
      const sCrs = String(sub.course_cd || subDept?.course_cd || subBatch?.course_cd || '').trim();
      const sBr = String(sub.branch_cd || subDept?.branch_cd || subDept?.code || '').trim();
      const sBatCd = String(sub.batch_cd || subBatch?.batch_cd || subBatch?.code || '').trim();
      const sSem = String(sub.sem_cd || sub.semester || '').replace(/\D/g, '').trim();
      if (isRestrictedScope) {
        const sidLow = sid.toLowerCase();
        const scLow = String(sub.code || '').toLowerCase();
        const subOk =
          scope.assignedSubjectIds?.has(sidLow) ||
          scope.assignedSubjectCodes?.has(scLow) ||
          (sub.department_id && scope.allowedDeptIds?.has(String(sub.department_id).toLowerCase())) ||
          (sCrs && sBr && scope.allowedCourseBranchPairs?.has(`${sCrs.toLowerCase()}::${sBr.toLowerCase()}`)) ||
          (sBr && scope.allowedBranchCodes?.has(sBr.toLowerCase()) && (!sCrs || scope.allowedCourseCds?.has(sCrs.toLowerCase())));
        if (!subOk) continue;
      }
      if (sSem) semOptSet.add(sSem);
      subjOptMap.set(sid, {
        id: sid,
        code: String(sub.code || sid),
        sub_addinfo: cleanSubjectAddInfo(sub.sub_addinfo, sub.code) || undefined,
        name: String(sub.name || sub.code || sid),
        course_cd: sCrs,
        branch_cd: sBr,
        department_id: String(sub.department_id || ''),
        batch_id: String(sub.batch_id || ''),
        batch_cd: sBatCd,
        sem_cd: sSem,
      });
    }

    // 2. Also merge any values present only in fed marks + build filterCombos
    for (const r of scopedRows) {
      const cCd = String(r.course_cd || '').trim();
      if (cCd && !courseOptMap.has(cCd.toLowerCase())) {
        courseOptMap.set(cCd.toLowerCase(), { id: cCd, code: cCd, name: courseNameByCode.get(cCd.toLowerCase()) || cCd });
      }

      const bCd = String(r.branch_cd || '').trim();
      if (bCd) {
        const resolvedBrName =
          (cCd ? branchNameByCourseAndCode.get(`${cCd.toLowerCase()}::${bCd.toLowerCase()}`) : undefined) ||
          r.sa_branch_name ||
          branchNameByCode.get(bCd.toLowerCase()) ||
          bCd;
        const brPrefix = `${cCd.toLowerCase()}::${bCd.toLowerCase()}::`;
        const alreadyHasBranch = Array.from(branchOptMap.keys()).some((k) => k.startsWith(brPrefix));
        if (!alreadyHasBranch) {
          branchOptMap.set(`${brPrefix}${resolvedBrName.toLowerCase()}`, {
            id: String(r.st_department_id || r.sub_department_id || `${cCd}-${bCd}`),
            code: bCd,
            name: resolvedBrName,
            course_cd: cCd,
            department_id: String(r.st_department_id || r.sub_department_id || ''),
          });
        }
      }

      const rawBt = String(r.batch_cd || '').trim();
      const btMeta = rawBt ? resolveBatchMeta(cCd, rawBt, r.st_batch_id) : null;
      const btKey = btMeta?.code || rawBt;
      if (btKey && btMeta) {
        batchOptSet.add(btKey);
        const batMapKey = `${cCd.toLowerCase()}::${bCd.toLowerCase()}::${btKey.toLowerCase()}`;
        const batCourseWideKey = `${cCd.toLowerCase()}::::${btKey.toLowerCase()}`;
        if (!batchOptionMap.has(batMapKey) && !batchOptionMap.has(batCourseWideKey)) {
          batchOptionMap.set(batMapKey, {
            id: btMeta.id,
            code: btKey,
            name: btMeta.name,
            year: btMeta.year,
            course_cd: cCd,
            branch_cd: bCd,
            department_id: btMeta.department_id,
            aliases: btMeta.aliases,
          });
        }
      }

      const sm = String(r.sem_cd || '').replace(/\D/g, '').trim();
      if (sm) semOptSet.add(sm);

      const sc = String(r.sec_cd || '').trim();
      if (sc && sc.toUpperCase() !== 'ALL') {
        secOptSet.add(sc);
        const secExists = Array.from(sectionOptionMap.values()).some(
          (so) =>
            so.code.toLowerCase() === sc.toLowerCase() &&
            (!so.course_cd || !cCd || so.course_cd.toLowerCase() === cCd.toLowerCase()),
        );
        if (!secExists) {
          sectionOptionMap.set(`row::${cCd}::${bCd}::${sc}`, {
            id: String(r.st_section_id || sc),
            code: sc,
            name: String(r.st_section_name || (sc.length <= 2 ? `Section ${sc}` : sc)),
            course_id: '',
            course_cd: cCd,
            department_id: String(r.st_department_id || ''),
            branch_cd: bCd,
            batch_id: String(r.st_batch_id || ''),
            batch_cd: btKey,
            semester: sm,
          });
        }
      }

      const sid = String(r.subject_id || '');
      if (sid) {
        if (!subjOptMap.has(sid)) {
          subjOptMap.set(sid, {
            id: sid,
            code: String(r.subject_code || sid),
            sub_addinfo: cleanSubjectAddInfo(r.subject_addinfo, r.subject_code) || undefined,
            name: String(r.subject_name || r.subject_code || sid),
            course_cd: cCd,
            branch_cd: bCd,
            department_id: String(r.sub_department_id || ''),
            batch_id: '',
            batch_cd: btKey,
            sem_cd: sm,
          });
        }
        const comboKey = `${cCd.toLowerCase()}::${bCd.toLowerCase()}::${btKey.toLowerCase()}::${sm}::${sid}`;
        if (!comboMap.has(comboKey)) {
          comboMap.set(comboKey, {
            colg_cd: collegeInfo.code,
            course_cd: cCd,
            branch_cd: bCd,
            batch_cd: btKey,
            sem_cd: sm,
            subject_id: sid,
          });
        }
      }
    }

    // Apply user-selected UI filters within the already-enforced role scope
    const fCourse = String(query?.courseCd || query?.course_cd || 'ALL').trim();
    const fBranch = String(query?.branchCd || query?.branch_cd || query?.departmentId || 'ALL').trim();
    const fBatch = String(query?.batchId || query?.batch_cd || 'ALL').trim();
    const fSem = String(query?.semester || query?.sem_cd || 'ALL').trim();
    const fSec = String(query?.section || query?.sec_cd || 'ALL').trim();
    const fSubj = String(query?.subjectId || query?.subject_id || 'ALL').trim();
    const fSearch = String(query?.search || '').trim().toLowerCase();

    const batchTargets = new Set<string>([fBatch.toLowerCase()]);
    if (fBatch && fBatch !== 'ALL') {
      const matchedB = batches.find(
        (b: any) =>
          String(b.id).toLowerCase() === fBatch.toLowerCase() ||
          String(b.code || '').toLowerCase() === fBatch.toLowerCase() ||
          String(b.batch_cd || '').toLowerCase() === fBatch.toLowerCase() ||
          String(b.year || '') === fBatch,
      );
      if (matchedB) {
        [matchedB.id, matchedB.code, matchedB.batch_cd, matchedB.year]
          .filter(Boolean)
          .forEach((v) => batchTargets.add(String(v).toLowerCase()));
      }
    }

    const filteredRows = scopedRows.filter((r: any) => {
      if (fCourse && fCourse !== 'ALL' && String(r.course_cd || '').toLowerCase() !== fCourse.toLowerCase()) return false;
      if (fBranch && fBranch !== 'ALL') {
        const bLow = fBranch.toLowerCase();
        const matchesBr =
          String(r.branch_cd || '').toLowerCase() === bLow ||
          String(r.sub_department_id || '').toLowerCase() === bLow ||
          String(r.st_department_id || '').toLowerCase() === bLow ||
          String(r.sa_branch_code || '').toLowerCase() === bLow;
        if (!matchesBr) return false;
      }
      if (fBatch && fBatch !== 'ALL') {
        const rb = String(r.batch_cd || '').toLowerCase();
        const rbid = String(r.st_batch_id || '').toLowerCase();
        if (!batchTargets.has(rb) && !batchTargets.has(rbid)) return false;
      }
      if (fSem && fSem !== 'ALL') {
        const targetSem = fSem.replace(/\D/g, '') || fSem;
        const rSem = String(r.sem_cd || '').replace(/\D/g, '') || String(r.sem_cd || '');
        if (rSem !== targetSem) return false;
      }
      if (fSec && fSec !== 'ALL') {
        const secLow = fSec.toLowerCase();
        const rSecLow = String(r.sec_cd || '').toLowerCase();
        const stSecIdLow = String(r.st_section_id || '').toLowerCase();
        const stSecCdLow = String(r.st_section_code || '').toLowerCase();
        const stSecNameLow = String(r.st_section_name || '').toLowerCase();
        const matchedSecObj = Array.from(sectionOptionMap.values()).find(
          (so) => so.id.toLowerCase() === secLow || so.code.toLowerCase() === secLow || so.name.toLowerCase() === secLow,
        );
        const secTargets = new Set<string>(
          [secLow, matchedSecObj?.id, matchedSecObj?.code, matchedSecObj?.name].filter(Boolean).map((x) => String(x).toLowerCase()),
        );
        if (
          rSecLow !== 'all' &&
          !secTargets.has(rSecLow) &&
          !secTargets.has(stSecIdLow) &&
          !secTargets.has(stSecCdLow) &&
          !secTargets.has(stSecNameLow)
        ) {
          return false;
        }
        if (rSecLow === 'all' && (stSecIdLow || stSecCdLow)) {
          if (!secTargets.has(stSecIdLow) && !secTargets.has(stSecCdLow) && !secTargets.has(stSecNameLow)) return false;
        }
      }
      if (fSubj && fSubj !== 'ALL' && String(r.subject_id) !== fSubj && String(r.subject_code || '').toLowerCase() !== fSubj.toLowerCase()) {
        return false;
      }
      const ex = String(r.exam_type || '').toUpperCase();
      if (query?.exams && !requestedExams.includes(ex)) return false;
      if (fSearch) {
        const hay = `${r.student_name || ''} ${r.rollno || ''} ${r.registration_no || ''} ${r.subject_code || ''} ${r.subject_addinfo || ''} ${r.subject_name || ''}`.toLowerCase();
        if (!hay.includes(fSearch)) return false;
      }
      return true;
    });

    // Determine active exam columns & subjects present in filtered set (including Sessional, Practical INT/EXT & renamed labels)
    const presentExamSet = new Set<string>(filteredRows.map((r: any) => this.normalizeExamTypeKey(r.exam_type)));
    const activeExamTypes = this.sortExamTypesCanonical(
      query?.exams
        ? requestedExams.filter((ex) => presentExamSet.size === 0 || presentExamSet.has(ex))
        : presentExamSet,
    );
    const displayExamTypes = activeExamTypes.length > 0 ? activeExamTypes : ['UT', 'MID'];

    const subjectOrderMap = new Map<string, { id: string; code: string; sub_addinfo?: string; name: string; course_cd: string; branch_cd: string; sem_cd: string }>();
    const studentRowMap = new Map<string, any>();

    for (const r of filteredRows) {
      const sid = String(r.subject_id);
      if (!subjectOrderMap.has(sid)) {
        subjectOrderMap.set(sid, {
          id: sid,
          code: String(r.subject_code || sid),
          sub_addinfo: cleanSubjectAddInfo(r.subject_addinfo, r.subject_code) || undefined,
          name: String(r.subject_name || r.subject_code || sid),
          course_cd: String(r.course_cd || ''),
          branch_cd: String(r.branch_cd || ''),
          sem_cd: String(r.sem_cd || ''),
        });
      }

      const stKey = String(r.student_id);
      if (!studentRowMap.has(stKey)) {
        const primaryReg = resolvePrimaryRegNo(r);
        const rollVal = resolveStudentRollNo(r);
        const cCdStr = String(r.course_cd || '').trim();
        const bCdStr = String(r.branch_cd || '').trim();
        const smStr = String(r.sem_cd || '').replace(/\D/g, '').trim() || String(r.sem_cd || '').trim();
        const stBtMeta = r.batch_cd ? resolveBatchMeta(cCdStr, String(r.batch_cd || ''), r.st_batch_id) : null;
        const resolvedCourseName = (cCdStr ? courseNameByCode.get(cCdStr.toLowerCase()) : '') || cCdStr;
        const resolvedBranchName =
          (cCdStr && bCdStr ? branchNameByCourseAndCode.get(`${cCdStr.toLowerCase()}::${bCdStr.toLowerCase()}`) : '') ||
          (bCdStr ? branchNameByCode.get(bCdStr.toLowerCase()) : '') ||
          r.sa_branch_name ||
          bCdStr;
        const rawBatchLabel = stBtMeta?.year
          ? `Batch ${stBtMeta.year}`
          : String(stBtMeta?.name || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
        const resolvedSemName =
          (cCdStr && bCdStr && smStr ? semesterOptionMap.get(`${cCdStr.toLowerCase()}::${bCdStr.toLowerCase()}::${smStr}`)?.name : '') ||
          (smStr ? `Semester ${smStr}` : '');
        studentRowMap.set(stKey, {
          id: stKey,
          reg_no: primaryReg,
          roll_no: rollVal,
          registration_no: r.registration_no || primaryReg,
          university_roll_no: rollVal,
          student_name: r.student_name || 'Student',
          colg_cd: collegeInfo.code,
          college_name: collegeInfo.name,
          course_cd: cCdStr,
          course_name: resolvedCourseName,
          branch_cd: bCdStr,
          branch_name: resolvedBranchName,
          department_id: r.st_department_id || '',
          batch_cd: stBtMeta?.code || r.batch_cd || '',
          batch_name: rawBatchLabel || (r.batch_cd ? `Batch ${r.batch_cd}` : ''),
          sem_cd: smStr,
          sem_name: resolvedSemName,
          sec_id: r.st_section_id || '',
          sec_cd: r.sec_cd || 'ALL',
          marks: {} as Record<string, Record<string, { obt: number; total: number; pct: number | null; updated_at: string }>>,
          total_obt: 0,
          total_max: 0,
        });
      }

      const stObj = studentRowMap.get(stKey)!;
      if (!stObj.marks[sid]) stObj.marks[sid] = {};
      const ex = String(r.exam_type || '').toUpperCase();
      const obt = Number(r.obt_marks || 0);
      const tot = Number(r.total_marks || 0);
      const rBtMeta = r.batch_cd ? resolveBatchMeta(String(r.course_cd || ''), String(r.batch_cd || ''), r.st_batch_id) : null;
      stObj.marks[sid][ex] = {
        obt,
        total: tot,
        pct: tot > 0 ? Number(((obt / tot) * 100).toFixed(1)) : null,
        updated_at: r.updated_at,
        sem_cd: String(r.sem_cd || '').replace(/\D/g, '') || String(r.sem_cd || ''),
        batch_cd: rBtMeta?.code || String(r.batch_cd || ''),
        course_cd: String(r.course_cd || ''),
        branch_cd: String(r.branch_cd || ''),
        sec_cd: String(r.sec_cd || 'ALL'),
      };
      stObj.total_obt += obt;
      stObj.total_max += tot;
    }

    const reportSubjects = Array.from(subjectOrderMap.values()).sort((a, b) =>
      a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: 'base' }),
    );

    const students = Array.from(studentRowMap.values())
      .sort((a, b) => {
        const crsCmp = String(a.course_cd || '').localeCompare(String(b.course_cd || ''), undefined, { numeric: true });
        if (crsCmp !== 0) return crsCmp;
        return String(a.reg_no || a.roll_no || a.student_name || '').localeCompare(
          String(b.reg_no || b.roll_no || b.student_name || ''),
          undefined,
          { numeric: true },
        );
      })
      .map((st, idx) => {
        const pct = st.total_max > 0 ? Number(((st.total_obt / st.total_max) * 100).toFixed(1)) : null;
        const { grade, status } = this.computeGradeAndStatus(pct);
        return { sl_no: idx + 1, ...st, overall_pct: pct, grade, status };
      });

    // Build subject-level analytics across filtered rows
    const subjectAnalytics = reportSubjects.map((subj) => {
      const subStudents = students.filter((st) => st.marks[subj.id] && Object.keys(st.marks[subj.id]).length > 0);
      const examBreakdown: Record<string, { count: number; avgObt: number; avgTotal: number; avgPct: number }> = {};

      for (const ex of displayExamTypes) {
        const entries = subStudents.map((st) => st.marks[subj.id]?.[ex]).filter(Boolean);
        if (entries.length > 0) {
          const sumObt = entries.reduce((acc, e) => acc + e.obt, 0);
          const sumTot = entries.reduce((acc, e) => acc + e.total, 0);
          examBreakdown[ex] = {
            count: entries.length,
            avgObt: Number((sumObt / entries.length).toFixed(1)),
            avgTotal: Number((sumTot / entries.length).toFixed(1)),
            avgPct: sumTot > 0 ? Number(((sumObt / sumTot) * 100).toFixed(1)) : 0,
          };
        }
      }

      const subPcts = subStudents.map((st) => {
        const vals = Object.values(st.marks[subj.id] || {}) as Array<{ obt: number; total: number }>;
        const o = vals.reduce((acc, v) => acc + v.obt, 0);
        const t = vals.reduce((acc, v) => acc + v.total, 0);
        return t > 0 ? (o / t) * 100 : null;
      }).filter((p): p is number => p !== null);

      const passCount = subPcts.filter((p) => p >= 40).length;
      const subjCrsLow = String(subj.course_cd || '').trim().toLowerCase();
      const subjBrLow = String(subj.branch_cd || '').trim().toLowerCase();
      const subjSemDigits = String(subj.sem_cd || '').replace(/\D/g, '').trim();
      return {
        subject_id: subj.id,
        subject_code: subj.code,
        sub_addinfo: subj.sub_addinfo,
        subject_name: subj.name,
        course_cd: subj.course_cd,
        course_name: (subjCrsLow ? courseNameByCode.get(subjCrsLow) : '') || subj.course_cd,
        branch_cd: subj.branch_cd,
        branch_name:
          (subjCrsLow && subjBrLow ? branchNameByCourseAndCode.get(`${subjCrsLow}::${subjBrLow}`) : '') ||
          (subjBrLow ? branchNameByCode.get(subjBrLow) : '') ||
          subj.branch_cd,
        sem_cd: subj.sem_cd,
        sem_name:
          (subjCrsLow && subjBrLow && subjSemDigits
            ? semesterOptionMap.get(`${subjCrsLow}::${subjBrLow}::${subjSemDigits}`)?.name
            : '') || (subjSemDigits ? `Semester ${subjSemDigits}` : ''),
        studentsCount: subStudents.length,
        examBreakdown,
        overallAvgPct: subPcts.length > 0 ? Number((subPcts.reduce((a, b) => a + b, 0) / subPcts.length).toFixed(1)) : null,
        highestPct: subPcts.length > 0 ? Number(Math.max(...subPcts).toFixed(1)) : null,
        passCount,
        passRate: subPcts.length > 0 ? `${Math.round((passCount / subPcts.length) * 100)}%` : '0%',
      };
    });

    const pctList = students.map((s) => s.overall_pct).filter((p): p is number => p !== null);
    const passedStudents = pctList.filter((p) => p >= 40).length;

    return {
      success: true,
      college: collegeInfo,
      scope: {
        mode: scope.mode,
        role: scope.role,
        label: scope.label,
        warning: scope.warning,
      },
      studentView: false,
      clientFilterReady: scopedRows.length <= 25000,
      examTypes: displayExamTypes,
      subjects: reportSubjects,
      students,
      subjectAnalytics,
      filterOptions: {
        colleges: collegeOpts,
        courses: Array.from(courseOptMap.values()).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })),
        branches: Array.from(branchOptMap.values()).sort((a, b) => {
          const crsCmp = String(a.course_cd || '').localeCompare(String(b.course_cd || ''), undefined, { numeric: true });
          if (crsCmp !== 0) return crsCmp;
          return a.name.localeCompare(b.name);
        }),
        batches: Array.from(batchOptSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
        batchOptions: Array.from(batchOptionMap.values()).sort((a, b) => {
          const yDiff = (Number(b.year) || 0) - (Number(a.year) || 0);
          if (yDiff !== 0) return yDiff;
          return a.code.localeCompare(b.code, undefined, { numeric: true });
        }),
        semesters: Array.from(semOptSet).sort((a, b) => Number(a) - Number(b)).map((s) => ({ code: s, name: `Semester ${s}` })),
        semesterOptions: Array.from(semesterOptionMap.values()).sort((a, b) => Number(a.code) - Number(b.code)),
        sections: Array.from(secOptSet).sort(),
        sectionOptions: Array.from(sectionOptionMap.values()).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })),
        subjects: Array.from(subjOptMap.values()).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })),
        filterCombos: Array.from(comboMap.values()),
      },
      kpis: {
        totalStudents: students.length,
        totalEntries: filteredRows.length,
        subjectsEvaluated: reportSubjects.length,
        avgPct: pctList.length > 0 ? Number((pctList.reduce((a, b) => a + b, 0) / pctList.length).toFixed(1)) : null,
        passRate: pctList.length > 0 ? `${Math.round((passedStudents / pctList.length) * 100)}%` : '0%',
        highestPct: pctList.length > 0 ? Number(Math.max(...pctList).toFixed(1)) : null,
      },
    };
  }

  async exportExcelMarksReport(tenantSlug: string, query: any = {}, user?: any): Promise<{ buffer: Buffer; filename: string }> {
    const report = await this.getExcelMarksReport(tenantSlug, query, user);
    const ExcelJS = require('exceljs') as typeof import('exceljs');
    const wb = new ExcelJS.Workbook();
    const headerBorder: Partial<ExcelJS.Borders> = {
      top: { style: 'thin', color: { argb: 'FFFFFFFF' } },
      left: { style: 'thin', color: { argb: 'FFFFFFFF' } },
      bottom: { style: 'thin', color: { argb: 'FFFFFFFF' } },
      right: { style: 'thin', color: { argb: 'FFFFFFFF' } },
    };
    const cellBorder: Partial<ExcelJS.Borders> = {
      top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    };

    if (report.studentView) {
      const ws = wb.addWorksheet('My_Marks_Report');
      const exams = report.examTypes;
      const cols = ['Subject Code', 'Subject Name', 'Sem', ...exams.flatMap((ex) => [`${ex} Obt`, `${ex} Max`]), 'Total Obt', 'Total Max', 'Overall %', 'Status'];
      const hdr = ws.getRow(1);
      hdr.height = 24;
      cols.forEach((label, idx) => {
        const cell = hdr.getCell(idx + 1);
        cell.value = label;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2D2575' } };
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = headerBorder;
      });
      (report.studentSubjects || []).forEach((subj: any, rIdx: number) => {
        const row = ws.getRow(rIdx + 2);
        const formattedName = formatSubjectHeaderLabel(subj.subject_name, subj.sub_addinfo, subj.subject_code) || subj.subject_name;
        const vals: any[] = [
          subj.subject_code,
          formattedName,
          subj.sem_cd,
          ...exams.flatMap((ex) => {
            const rec = subj.exams?.[ex];
            return rec ? [rec.obt, rec.total] : ['-', '-'];
          }),
          subj.total_obt,
          subj.total_max,
          subj.percentage !== null ? `${subj.percentage}%` : '-',
          subj.status,
        ];
        vals.forEach((v, cIdx) => {
          const cell = row.getCell(cIdx + 1);
          cell.value = v;
          cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF1E293B' } };
          cell.alignment = { horizontal: cIdx === 1 ? 'left' : 'center', vertical: 'middle' };
          cell.border = cellBorder;
        });
      });
      ws.columns.forEach((col, i) => {
        col.width = i === 1 ? 30 : 13;
      });
      const outBuf = await wb.xlsx.writeBuffer();
      const regTag = report.studentInfo?.reg_no || report.studentInfo?.registration_no || report.studentInfo?.roll_no || 'STUDENT';
      return {
        buffer: Buffer.from(outBuf as ArrayBuffer),
        filename: `MARKS_REPORT_${regTag}.xlsx`.replace(/[^a-zA-Z0-9_.-]/g, '_'),
      };
    }

    const ws = wb.addWorksheet('Marks_Evaluation_Report', {
      views: [{ state: 'frozen', xSplit: 4, ySplit: 3 }],
    });
    const baseHeaders = ['Sl No', 'Reg No', 'Roll No', 'Student Name', 'College', 'Course', 'Branch', 'Batch', 'Semester', 'Section'];
    const subjectColors = ['FFF36C21', 'FF5B4BFF', 'FF0D9488', 'FF0284C7', 'FF7C3AED', 'FFDB2777'];
    const examColors: Record<string, string> = {
      UT: 'FF4F46E5',
      MID: 'FF0D9488',
      '1ST SESSIONAL': 'FF0D9488',
      '2ND SESSIONAL': 'FF0284C7',
      PREU: 'FFD97706',
      EXTU: 'FFE11D48',
      INT: 'FF0891B2',
      EXT: 'FF059669',
    };
    const r1 = ws.getRow(1);
    const r2 = ws.getRow(2);
    const r3 = ws.getRow(3);
    r1.height = 36;
    r2.height = 22;
    r3.height = 20;

    baseHeaders.forEach((h, idx) => {
      const colNum = idx + 1;
      const cell = r1.getCell(colNum);
      cell.value = h;
      ws.mergeCells(1, colNum, 3, colNum);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2D2575' } };
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = headerBorder;
    });

    const examTypes = report.examTypes;
    const subjects = report.subjects;
    const colsPerSubject = examTypes.length * 2;
    subjects.forEach((subj: any, sIdx: number) => {
      const startCol = baseHeaders.length + 1 + sIdx * colsPerSubject;
      const endCol = startCol + colsPerSubject - 1;
      const topCell = r1.getCell(startCol);
      const subjCode = String(subj.code || '').trim();
      const topLabel = formatSubjectHeaderLabel(subj.name, subj.sub_addinfo, subjCode);
      topCell.value = topLabel
        ? {
          richText: [
            { text: `${topLabel}\n`, font: { name: 'Calibri', size: 9, bold: false, color: { argb: 'FFF1F5F9' } } },
            { text: subjCode, font: { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } } },
          ],
        }
        : subjCode;
      if (endCol > startCol) ws.mergeCells(1, startCol, 1, endCol);
      topCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: subjectColors[sIdx % subjectColors.length] } };
      topCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      topCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      examTypes.forEach((ex, eIdx) => {
        const exStart = startCol + eIdx * 2;
        const exCell = r2.getCell(exStart);
        exCell.value = ex;
        ws.mergeCells(2, exStart, 2, exStart + 1);
        exCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: examColors[ex] || 'FF4F46E5' } };
        exCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        exCell.alignment = { horizontal: 'center', vertical: 'middle' };
        r3.getCell(exStart).value = 'OBT M';
        r3.getCell(exStart + 1).value = 'Total M';
        [r3.getCell(exStart), r3.getCell(exStart + 1)].forEach((c) => {
          c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF231C5C' } };
          c.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
          c.alignment = { horizontal: 'center', vertical: 'middle' };
        });
      });
    });

    const overallCol = baseHeaders.length + subjects.length * colsPerSubject + 1;
    const ovCell = r1.getCell(overallCol);
    ovCell.value = 'Overall (%)';
    ws.mergeCells(1, overallCol, 3, overallCol);
    ovCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } };
    ovCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    ovCell.alignment = { horizontal: 'center', vertical: 'middle' };

    report.students.forEach((st: any, rowIdx: number) => {
      const row = ws.getRow(4 + rowIdx);
      const regVal = st.reg_no || st.registration_no || '';
      const rollVal =
        st.university_roll_no !== undefined
          ? st.university_roll_no
          : st.roll_no && st.roll_no !== regVal
            ? st.roll_no
            : '';
      const vals = [
        st.sl_no,
        regVal,
        rollVal,
        st.student_name,
        st.college_name || report?.college?.name || st.colg_cd,
        st.course_name || st.course_cd,
        st.branch_name || st.branch_cd,
        st.batch_name || st.batch_cd,
        st.sem_name || (st.sem_cd ? `Semester ${st.sem_cd}` : ''),
        st.sec_cd,
      ];
      vals.forEach((v, cIdx) => {
        const c = row.getCell(cIdx + 1);
        const isIdCol = cIdx === 1 || cIdx === 2;
        c.value = isIdCol ? String(v ?? '') : v;
        if (isIdCol) c.numFmt = '@';
        c.alignment = { horizontal: cIdx === 3 ? 'left' : 'center', vertical: 'middle' };
        c.border = cellBorder;
      });
      subjects.forEach((subj: any, sIdx: number) => {
        const startCol = baseHeaders.length + 1 + sIdx * colsPerSubject;
        examTypes.forEach((ex, eIdx) => {
          const exStart = startCol + eIdx * 2;
          const rec = st.marks?.[subj.id]?.[ex];
          const obtC = row.getCell(exStart);
          const totC = row.getCell(exStart + 1);
          obtC.value = rec ? rec.obt : '-';
          totC.value = rec ? rec.total : '-';
          obtC.alignment = { horizontal: 'center', vertical: 'middle' };
          totC.alignment = { horizontal: 'center', vertical: 'middle' };
          obtC.border = cellBorder;
          totC.border = cellBorder;
        });
      });
      const pctC = row.getCell(overallCol);
      pctC.value = st.overall_pct !== null && st.overall_pct !== undefined ? `${st.overall_pct}%` : '-';
      pctC.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF047857' } };
      pctC.alignment = { horizontal: 'center', vertical: 'middle' };
      pctC.border = cellBorder;
    });

    [7, 16, 18, 26, 11, 14, 14, 10, 9, 9].forEach((w, idx) => { ws.getColumn(idx + 1).width = w; });
    for (let c = baseHeaders.length + 1; c <= overallCol; c++) ws.getColumn(c).width = 11;

    const outBuf = await wb.xlsx.writeBuffer();
    return {
      buffer: Buffer.from(outBuf as ArrayBuffer),
      filename: `MARKS_REPORT_${report.college.code}_${report.scope.role}.xlsx`.replace(/[^a-zA-Z0-9_.-]/g, '_'),
    };
  }

  async getToppersAnalytics(tenantSlug: string, query: any = {}, user?: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    const schema = `tenant_${slug}`;
    const examTypeFilter = String(query?.examType || query?.exams || 'ALL').trim().toUpperCase();
    const courseFilter = String(query?.courseCd || query?.course_cd || 'ALL').trim();
    const semFilter = String(query?.semester || query?.sem_cd || 'ALL').trim();
    const limit = Math.min(Math.max(parseInt(String(query?.limit || '15'), 10) || 15, 3), 50);

    // Fetch single scoped base report (supports UT/MID/PREU/EXTU + semester filtering)
    const baseReport = await this.getExcelMarksReport(
      slug,
      {
        semester: semFilter !== 'ALL' ? semFilter : undefined,
        exams: examTypeFilter !== 'ALL' ? examTypeFilter : undefined,
      },
      user,
    );

    const ds = this.tenantSchemaService.getDataSource();
    const courses = await ds
      .query(`SELECT id, course_cd, code, name FROM "${schema}".courses WHERE COALESCE(is_active, true) = true`)
      .catch(() => []);
    const courseNameByCode = new Map<string, string>();
    for (const c of courses) {
      const code = String(c.course_cd || c.code || '').trim();
      if (code) courseNameByCode.set(code.toLowerCase(), String(c.name || code));
    }

    const resolveCourseName = (cd: string) =>
      courseNameByCode.get(String(cd || '').trim().toLowerCase()) || cd || 'General';

    // Map each student into enriched ranked topper entry with per-exam & per-subject breakdown
    const allStudentsRaw: any[] = (baseReport.students || []).filter(
      (st: any) => st.overall_pct !== null && st.overall_pct !== undefined && Number(st.total_max || 0) > 0,
    );

    // Optional fallback: if exam_marks_bulk has 0 rows yet, summarize online student_results if present
    let sourceTag: 'EXCEL_BULK' | 'ONLINE_RESULTS' | 'NONE' = allStudentsRaw.length > 0 ? 'EXCEL_BULK' : 'NONE';
    let workingStudents = allStudentsRaw;

    if (workingStudents.length === 0 && examTypeFilter === 'ALL' && ['COLLEGE', 'CLERK_COLLEGE'].includes(baseReport.scope?.mode || '')) {
      const onlineRows = await ds
        .query(
          `SELECT s.id::text AS id, COALESCE(NULLIF(TRIM(s.registration_no), ''), NULLIF(TRIM(s.rollno), ''), '') AS roll_no,
                  s.registration_no, s.name AS student_name,
                  COALESCE(s.course_cd, ep.course_cd, 'GENERAL') AS course_cd,
                  COALESCE(ep.branch_cd, '') AS branch_cd,
                  COALESCE(s.batch_cd, ep.batch_cd, '') AS batch_cd,
                  COALESCE(ep.semester::text, '1') AS sem_cd,
                  SUM(COALESCE(sr.marks_obtained, 0)) AS total_obt,
                  SUM(COALESCE(NULLIF(ep.max_marks, 0), 100)) AS total_max,
                  COUNT(*) AS subjects_count
           FROM "${schema}".student_results sr
           JOIN "${schema}".students s ON s.id::text = sr.student_id::text
           LEFT JOIN "${schema}".examination_papers ep ON ep.id::text = sr.paper_id::text
           WHERE sr.eval_status = 'EVALUATED' OR sr.marks_obtained IS NOT NULL
           GROUP BY s.id, s.rollno, s.registration_no, s.name, s.course_cd, ep.course_cd, ep.branch_cd, s.batch_cd, ep.batch_cd, ep.semester`,
        )
        .catch(() => []);

      if (onlineRows.length > 0) {
        sourceTag = 'ONLINE_RESULTS';
        workingStudents = onlineRows.map((r: any) => {
          const obt = Number(r.total_obt || 0);
          const max = Number(r.total_max || 0);
          const pct = max > 0 ? Number(((obt / max) * 100).toFixed(1)) : 0;
          const { grade, status } = this.computeGradeAndStatus(pct);
          return {
            id: r.id,
            reg_no: r.roll_no,
            roll_no: r.roll_no,
            registration_no: r.registration_no,
            student_name: r.student_name,
            course_cd: r.course_cd,
            branch_cd: r.branch_cd,
            batch_cd: r.batch_cd,
            sem_cd: r.sem_cd,
            marks: {},
            total_obt: obt,
            total_max: max,
            overall_pct: pct,
            grade,
            status,
            subjectsEvaluatedCount: Number(r.subjects_count || 1),
          };
        });
      }
    }

    const enrichStudent = (st: any) => {
      const perExam: Record<string, { obt: number; total: number; pct: number | null }> = {};
      let subjCount = st.subjectsEvaluatedCount || 0;

      if (st.marks && typeof st.marks === 'object') {
        const subjectEntries = Object.values(st.marks) as Array<Record<string, any>>;
        subjCount = subjectEntries.filter((exMap) => exMap && Object.keys(exMap).length > 0).length;
        for (const exMap of subjectEntries) {
          for (const [exKey, rec] of Object.entries(exMap || {})) {
            if (!perExam[exKey]) perExam[exKey] = { obt: 0, total: 0, pct: null };
            perExam[exKey].obt += Number(rec?.obt || 0);
            perExam[exKey].total += Number(rec?.total || 0);
          }
        }
        for (const exKey of Object.keys(perExam)) {
          const e = perExam[exKey];
          e.pct = e.total > 0 ? Number(((e.obt / e.total) * 100).toFixed(1)) : null;
        }
      }

      const resolvedReg = st.reg_no || st.registration_no || st.roll_no || '-';
      return {
        id: st.id,
        reg_no: resolvedReg,
        roll_no: resolvedReg,
        registration_no: st.registration_no || '',
        university_roll_no: st.university_roll_no || (st.roll_no && st.roll_no !== resolvedReg ? st.roll_no : '') || '',
        student_name: st.student_name || 'Student',
        course_cd: st.course_cd || 'GENERAL',
        course_name: resolveCourseName(st.course_cd || 'GENERAL'),
        branch_cd: st.branch_cd || '',
        batch_cd: st.batch_cd || '',
        sem_cd: st.sem_cd || '1',
        total_obt: Number(st.total_obt || 0),
        total_max: Number(st.total_max || 0),
        overall_pct: Number(st.overall_pct || 0),
        grade: st.grade,
        status: st.status,
        subjectsCount: subjCount,
        perExam,
        marks: st.marks || {},
      };
    };

    const sortToppers = (arr: any[]) =>
      [...arr]
        .sort((a, b) => {
          if (b.overall_pct !== a.overall_pct) return b.overall_pct - a.overall_pct;
          if (b.total_obt !== a.total_obt) return b.total_obt - a.total_obt;
          if (b.subjectsCount !== a.subjectsCount) return b.subjectsCount - a.subjectsCount;
          return String(a.roll_no).localeCompare(String(b.roll_no), undefined, { numeric: true });
        })
        .map((st, idx) => ({ rank: idx + 1, ...st }));

    const allEnriched = workingStudents.map(enrichStudent);
    const collegeLeaderboard = sortToppers(allEnriched);

    // Group by Course for Course-Level Champions + Course Comparative Chart
    const byCourseMap = new Map<string, any[]>();
    for (const st of allEnriched) {
      const key = String(st.course_cd || 'GENERAL').trim() || 'GENERAL';
      if (!byCourseMap.has(key)) byCourseMap.set(key, []);
      byCourseMap.get(key)!.push(st);
    }

    const courseAnalytics = Array.from(byCourseMap.entries())
      .map(([cCd, list]) => {
        const ranked = sortToppers(list);
        const pcts = ranked.map((s) => s.overall_pct);
        const avgPct = pcts.length > 0 ? Number((pcts.reduce((a, b) => a + b, 0) / pcts.length).toFixed(1)) : 0;
        const passCount = pcts.filter((p) => p >= 40).length;
        const distCount = pcts.filter((p) => p >= 75).length;
        const examAvg: Record<string, number> = {};
        for (const ex of ['UT', 'MID', 'PREU', 'EXTU']) {
          const vals = ranked.map((s) => s.perExam?.[ex]?.pct).filter((v): v is number => v !== null && v !== undefined);
          if (vals.length > 0) {
            examAvg[ex] = Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1));
          }
        }
        return {
          course_cd: cCd,
          course_name: resolveCourseName(cCd),
          studentsEvaluated: ranked.length,
          avgPct,
          highestPct: ranked[0]?.overall_pct ?? 0,
          lowestPct: ranked[ranked.length - 1]?.overall_pct ?? 0,
          passRate: ranked.length > 0 ? Number(((passCount / ranked.length) * 100).toFixed(1)) : 0,
          distinctionCount: distCount,
          examAvg,
          champion: ranked[0] || null,
          toppers: ranked.slice(0, 5),
        };
      })
      .sort((a, b) => b.highestPct - a.highestPct || b.studentsEvaluated - a.studentsEvaluated);

    // Filter active slice if a specific Course pill is selected
    const activeEnriched =
      courseFilter && courseFilter !== 'ALL'
        ? allEnriched.filter((s) => String(s.course_cd).toLowerCase() === courseFilter.toLowerCase())
        : allEnriched;

    const activeRanked = sortToppers(activeEnriched);
    const activePcts = activeRanked.map((s) => s.overall_pct).sort((a, b) => a - b);

    const midIdx = Math.floor(activePcts.length / 2);
    const medianPct =
      activePcts.length === 0
        ? null
        : activePcts.length % 2 === 1
          ? activePcts[midIdx]
          : Number(((activePcts[midIdx - 1] + activePcts[midIdx]) / 2).toFixed(1));

    const meanPct =
      activePcts.length > 0
        ? Number((activePcts.reduce((a, b) => a + b, 0) / activePcts.length).toFixed(1))
        : null;

    const passCount = activePcts.filter((p) => p >= 40).length;
    const distinctionCount = activePcts.filter((p) => p >= 75).length;

    // 5-band performance distribution histogram
    const bands = [
      { key: 'DISTINCTION', label: '85–100%', subLabel: 'Distinction', min: 85, max: 100.1, color: '#00C48C' },
      { key: 'FIRST', label: '70–84%', subLabel: 'First Class', min: 70, max: 85, color: '#5B4BFF' },
      { key: 'SECOND', label: '55–69%', subLabel: 'Second Class', min: 55, max: 70, color: '#0EA5E9' },
      { key: 'PASS', label: '40–54%', subLabel: 'Pass', min: 40, max: 55, color: '#F59E0B' },
      { key: 'AT_RISK', label: '< 40%', subLabel: 'Needs Attention', min: -1, max: 40, color: '#F04438' },
    ];
    const scoreDistribution = bands.map((b) => {
      const count = activePcts.filter((p) => p >= b.min && p < b.max).length;
      const sharePct = activePcts.length > 0 ? Number(((count / activePcts.length) * 100).toFixed(1)) : 0;
      return { key: b.key, label: b.label, subLabel: b.subLabel, count, sharePct, color: b.color };
    });

    // Exam-type progression benchmarks (UT -> MID -> PREU -> EXTU) for active cohort
    const examBenchmarks = ['UT', 'MID', 'PREU', 'EXTU']
      .map((ex) => {
        const vals = activeRanked
          .map((s) => s.perExam?.[ex]?.pct)
          .filter((v): v is number => v !== null && v !== undefined);
        if (vals.length === 0) return null;
        const avg = Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1));
        const max = Number(Math.max(...vals).toFixed(1));
        const min = Number(Math.min(...vals).toFixed(1));
        const passed = vals.filter((v) => v >= 40).length;
        return {
          examType: ex,
          studentsCount: vals.length,
          avgPct: avg,
          highestPct: max,
          lowestPct: min,
          passRate: Number(((passed / vals.length) * 100).toFixed(1)),
        };
      })
      .filter(Boolean);

    // Subject benchmarks filtered to active course if chosen
    const subjectBenchmarks = (baseReport.subjectAnalytics || [])
      .filter((sa: any) => !courseFilter || courseFilter === 'ALL' || String(sa.course_cd).toLowerCase() === courseFilter.toLowerCase())
      .slice(0, 12);

    return {
      success: true,
      college: baseReport.college,
      scope: baseReport.scope,
      source: sourceTag,
      activeFilters: {
        courseCd: courseFilter,
        examType: examTypeFilter,
        semester: semFilter,
      },
      filterOptions: baseReport.filterOptions,
      kpis: {
        studentsEvaluated: activeRanked.length,
        coursesCovered: courseAnalytics.length,
        subjectsEvaluated: subjectBenchmarks.length,
        meanPct,
        medianPct,
        highestPct: activeRanked[0]?.overall_pct ?? null,
        passRate: activeRanked.length > 0 ? Number(((passCount / activeRanked.length) * 100).toFixed(1)) : 0,
        distinctionCount,
        distinctionPct: activeRanked.length > 0 ? Number(((distinctionCount / activeRanked.length) * 100).toFixed(1)) : 0,
        collegeChampion: collegeLeaderboard[0] || null,
        activeChampion: activeRanked[0] || null,
      },
      podium: activeRanked.slice(0, 3),
      leaderboard: activeRanked.slice(0, limit),
      collegeToppers: collegeLeaderboard.slice(0, 10),
      courseAnalytics,
      scoreDistribution,
      examBenchmarks,
      subjectBenchmarks,
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // ROLE-BASED PERFORMANCE ANALYTICS (HOD / FACULTY / STUDENT — MARKS + ATTENDANCE)
  // ═══════════════════════════════════════════════════════════════════════════

  private async resolveTenantUserAndFaculty(schema: string, user: any) {
    const ds = this.tenantSchemaService.getDataSource();
    const userSub = String(user?.sub || user?.userId || user?.id || '').trim();
    const empId = String(user?.emp_id || user?.empId || '').trim();
    const email = String(user?.email || '').trim();

    const uRows = await ds
      .query(
        `SELECT id, email, name, role, assigned_roles, emp_id, department
         FROM "${schema}".users
         WHERE ($1 <> '' AND id::text = $1)
            OR ($2 <> '' AND LOWER(COALESCE(email, '')) = LOWER($2))
            OR ($3 <> '' AND LOWER(COALESCE(emp_id, '')) = LOWER($3))
         LIMIT 1`,
        [userSub, email, empId],
      )
      .catch(() => []);

    const tenantUserId = String(uRows[0]?.id || userSub || '').trim();
    const resolvedEmpId = String(empId || uRows[0]?.emp_id || '').trim();

    const facRows = await ds
      .query(
        `SELECT id, user_id, emp_id, department_id, subject_id, name, designation
         FROM "${schema}".faculty
         WHERE ($1 <> '' AND (user_id::text = $1 OR id::text = $1))
            OR ($2 <> '' AND LOWER(COALESCE(emp_id, '')) = LOWER($2))
            OR ($3 <> '' AND LOWER(COALESCE(email, '')) = LOWER($3))
         LIMIT 1`,
        [tenantUserId, resolvedEmpId, email],
      )
      .catch(() =>
        ds
          .query(
            `SELECT id, user_id, emp_id, department_id, subject_id, name, designation
             FROM "${schema}".faculty
             WHERE ($1 <> '' AND (user_id::text = $1 OR id::text = $1))
                OR ($2 <> '' AND LOWER(COALESCE(emp_id, '')) = LOWER($2))
             LIMIT 1`,
            [tenantUserId, resolvedEmpId],
          )
          .catch(() => []),
      );

    return {
      userRow: uRows[0] || null,
      facultyRow: facRows[0] || null,
      tenantUserId,
      resolvedEmpId,
      userSub,
      email,
    };
  }

  private async queryAttendanceRowsForTenant(schema: string, semesterFilter?: string) {
    const ds = this.tenantSchemaService.getDataSource();
    const semDigits = String(semesterFilter || '').replace(/\D/g, '').trim();
    const semClause =
      semDigits && semDigits !== '0'
        ? ` AND REGEXP_REPLACE(COALESCE(ses.sem_cd::text, sub.semester::text, ''), '\\D', '', 'g') = $1`
        : '';
    const params = semDigits && semDigits !== '0' ? [semDigits] : [];

    return ds
      .query(
        `SELECT ses.id::text AS session_id,
                ses.faculty_id::text AS faculty_id,
                ses.subject_id::text AS subject_id,
                COALESCE(NULLIF(sub.code, ''), ses.subject_id::text) AS subject_code,
                COALESCE(sub.name, sub.code, 'Subject') AS subject_name,
                sub.department_id::text AS sub_department_id,
                COALESCE(NULLIF(ses.course_cd, ''), sub.course_cd, stu.course_cd, 'GENERAL') AS course_cd,
                COALESCE(NULLIF(ses.branch_cd, ''), sub.branch_cd, '') AS branch_cd,
                COALESCE(ses.sem_cd::text, sub.semester::text, '1') AS sem_cd,
                TO_CHAR(ses.session_date, 'YYYY-MM') AS month_key,
                TO_CHAR(ses.session_date, 'Mon YY') AS month_label,
                ses.session_date::text AS session_date,
                ar.student_id::text AS student_id,
                COALESCE(NULLIF(TRIM(stu.registration_no), ''), NULLIF(TRIM(stu.rollno), ''), '') AS roll_no,
                stu.name AS student_name,
                stu.department_id::text AS stu_department_id,
                UPPER(COALESCE(ar.status, '')) AS att_status,
                COALESCE(ar.is_excused, false) AS is_excused
         FROM "${schema}".attendance_sessions ses
         LEFT JOIN "${schema}".attendance_records ar ON ar.session_id::text = ses.id::text
         LEFT JOIN "${schema}".subjects sub ON sub.id::text = ses.subject_id::text
         LEFT JOIN "${schema}".students stu ON stu.id::text = ar.student_id::text
         WHERE COALESCE(ses.is_cancelled, false) = false${semClause}`,
        params,
      )
      .catch(() => []);
  }

  private isPresentStatus(attStatus?: string, isExcused?: boolean): boolean {
    if (isExcused) return true;
    const s = String(attStatus || '').trim().toUpperCase();
    return s === 'PRESENT' || s === 'P' || s === 'LATE' || s === 'OD';
  }

  async getHodDashboardAnalytics(tenantSlug: string, query: any = {}, user?: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    const schema = `tenant_${slug}`;
    const ds = this.tenantSchemaService.getDataSource();

    const examTypeFilter = String(query?.examType || query?.exams || 'ALL').trim().toUpperCase();
    const semFilter = String(query?.semester || query?.sem_cd || 'ALL').trim();
    const selectedCourseBranchParam = String(query?.courseBranch || query?.course_branch || 'ALL').trim();

    const [courses, departments, subjects] = await Promise.all([
      ds.query(`SELECT id, course_cd, code, name FROM "${schema}".courses WHERE COALESCE(is_active, true) = true ORDER BY name ASC`).catch(() => []),
      ds.query(`SELECT id, code, branch_cd, course_cd, name, hod_user_id FROM "${schema}".departments WHERE COALESCE(is_active, true) = true ORDER BY name ASC`).catch(() => []),
      ds.query(`SELECT id, code, name, course_cd, branch_cd, department_id, semester FROM "${schema}".subjects WHERE COALESCE(is_active, true) = true ORDER BY code ASC`).catch(() =>
        ds.query(`SELECT id, code, name, course_cd, branch_cd, department_id FROM "${schema}".subjects WHERE COALESCE(is_active, true) = true ORDER BY code ASC`).catch(() => []),
      ),
    ]);

    const courseNameByCode = new Map<string, string>();
    for (const c of courses) {
      const code = String(c.course_cd || c.code || '').trim();
      if (code) courseNameByCode.set(code.toLowerCase(), String(c.name || code));
    }

    const identity = await this.resolveTenantUserAndFaculty(schema, user);
    const scope = await this.buildMarksRoleScope(slug, schema, user, departments, subjects);
    const hodScope = await this.resolveHodScope(slug, {
      userId: identity.tenantUserId || identity.userSub,
      empId: identity.resolvedEmpId,
      user,
    });

    const directUserIds = new Set(
      [identity.tenantUserId, identity.userSub].filter(Boolean).map((x) => x.toLowerCase()),
    );
    const allowedDeptSet = new Set<string>([
      ...Array.from(scope.allowedDeptIds || []),
      ...(hodScope.departmentIds || []).map((id: any) => String(id).toLowerCase()),
    ]);

    const rawRole = String(user?.role || '').toUpperCase();
    const isAdminAudit = ['SUPER_ADMIN', 'COLLEGE_ADMIN', 'ADMIN', 'DQAC'].includes(rawRole);

    const linkedDepts = isAdminAudit
      ? departments
      : departments.filter((d: any) => {
        const idLow = String(d.id || '').toLowerCase();
        if (d.hod_user_id && directUserIds.has(String(d.hod_user_id).toLowerCase())) return true;
        if (allowedDeptSet.has(idLow)) return true;
        return false;
      });

    // Deduplicate linked course-branch buckets using canonical key `${course_cd}::${branch_cd}`
    const courseBucketMetaMap = new Map<
      string,
      {
        key: string;
        label: string;
        course_cd: string;
        course_name: string;
        branch_cd: string;
        branch_name: string;
        department_ids: string[];
        department_codes: string[];
        isPrimaryHodLink: boolean;
      }
    >();

    for (const d of linkedDepts) {
      const courseCd = String(d.course_cd || 'GENERAL').trim() || 'GENERAL';
      const branchCd = String(d.branch_cd || d.code || d.name || 'MAIN').trim() || 'MAIN';
      const key = `${courseCd}::${branchCd}`.toUpperCase();
      const courseName = courseNameByCode.get(courseCd.toLowerCase()) || courseCd;
      const branchName = String(d.name || branchCd);
      const isPrimary = Boolean(d.hod_user_id && directUserIds.has(String(d.hod_user_id).toLowerCase()));

      if (!courseBucketMetaMap.has(key)) {
        courseBucketMetaMap.set(key, {
          key,
          label:
            courseName.toUpperCase() === branchName.toUpperCase()
              ? courseName
              : `${courseName} — ${branchName}`,
          course_cd: courseCd,
          course_name: courseName,
          branch_cd: branchCd,
          branch_name: branchName,
          department_ids: [String(d.id)],
          department_codes: [String(d.code || '').toLowerCase(), String(d.branch_cd || '').toLowerCase()].filter(Boolean),
          isPrimaryHodLink: isPrimary,
        });
      } else {
        const existing = courseBucketMetaMap.get(key)!;
        existing.department_ids.push(String(d.id));
        if (isPrimary) existing.isPrimaryHodLink = true;
      }
    }

    const matchCourseBucketKey = (courseCd?: string, branchCd?: string, deptId?: string): string | null => {
      const dId = String(deptId || '').trim().toLowerCase();
      const cLow = String(courseCd || '').trim().toLowerCase();
      const bLow = String(branchCd || '').trim().toLowerCase();

      if (dId) {
        for (const meta of courseBucketMetaMap.values()) {
          if (meta.department_ids.some((id) => id.toLowerCase() === dId)) return meta.key;
        }
      }
      if (cLow && bLow) {
        for (const meta of courseBucketMetaMap.values()) {
          if (
            meta.course_cd.toLowerCase() === cLow &&
            (meta.branch_cd.toLowerCase() === bLow || meta.department_codes.includes(bLow))
          ) {
            return meta.key;
          }
        }
      }
      if (cLow) {
        const cMatches = Array.from(courseBucketMetaMap.values()).filter((m) => m.course_cd.toLowerCase() === cLow);
        if (cMatches.length === 1) return cMatches[0].key;
      }
      if (bLow) {
        const bMatches = Array.from(courseBucketMetaMap.values()).filter(
          (m) => m.branch_cd.toLowerCase() === bLow || m.department_codes.includes(bLow),
        );
        if (bMatches.length === 1) return bMatches[0].key;
      }
      return null;
    };

    // Fetch scoped Excel marks report (respecting HOD role scope via buildMarksRoleScope)
    const marksReport = await this.getExcelMarksReport(
      slug,
      {
        semester: semFilter !== 'ALL' ? semFilter : undefined,
        exams: examTypeFilter !== 'ALL' ? examTypeFilter : undefined,
      },
      user,
    );

    const subjectMetaById = new Map<string, any>();
    for (const s of subjects) {
      subjectMetaById.set(String(s.id).toLowerCase(), s);
    }

    const evaluatedStudents = (marksReport.students || []).filter(
      (st: any) => st.overall_pct !== null && st.overall_pct !== undefined && Number(st.total_max || 0) > 0,
    );

    // Fetch all non-cancelled attendance rows in tenant and filter strictly to HOD's linked course-branches
    const rawAttendanceRows = await this.queryAttendanceRowsForTenant(
      schema,
      semFilter !== 'ALL' ? semFilter : undefined,
    );

    // Map per-course-branch metrics
    type CourseAgg = {
      key: string;
      students: any[];
      sessionIds: Set<string>;
      attTotal: number;
      attPresent: number;
      studentAttMap: Map<string, { id: string; roll_no: string; name: string; present: number; total: number }>;
      subjectAttMap: Map<string, { subject_id: string; subject_code: string; subject_name: string; sem_cd: string; sessionIds: Set<string>; present: number; total: number }>;
    };

    const aggByBucket = new Map<string, CourseAgg>();
    for (const meta of courseBucketMetaMap.values()) {
      aggByBucket.set(meta.key, {
        key: meta.key,
        students: [],
        sessionIds: new Set(),
        attTotal: 0,
        attPresent: 0,
        studentAttMap: new Map(),
        subjectAttMap: new Map(),
      });
    }

    const monthlyTrendMap = new Map<string, { month: string; label: string; sessionIds: Set<string>; present: number; total: number; courseKey?: string }>();

    // Assign evaluated students into linked course-branch buckets
    for (const st of evaluatedStudents) {
      let bucketKey = matchCourseBucketKey(st.course_cd, st.branch_cd, st.department_id);
      if (!bucketKey && st.marks && typeof st.marks === 'object') {
        for (const subId of Object.keys(st.marks)) {
          const sm = subjectMetaById.get(subId.toLowerCase());
          bucketKey = matchCourseBucketKey(sm?.course_cd || st.course_cd, sm?.branch_cd || st.branch_cd, sm?.department_id);
          if (bucketKey) break;
        }
      }
      if (!bucketKey || !aggByBucket.has(bucketKey)) continue;

      const perExam: Record<string, { obt: number; total: number; pct: number | null }> = {};
      if (st.marks && typeof st.marks === 'object') {
        for (const exMap of Object.values(st.marks) as Array<Record<string, any>>) {
          for (const [exKey, rec] of Object.entries(exMap || {})) {
            if (!perExam[exKey]) perExam[exKey] = { obt: 0, total: 0, pct: null };
            perExam[exKey].obt += Number(rec?.obt || 0);
            perExam[exKey].total += Number(rec?.total || 0);
          }
        }
        for (const exKey of Object.keys(perExam)) {
          const e = perExam[exKey];
          e.pct = e.total > 0 ? Number(((e.obt / e.total) * 100).toFixed(1)) : null;
        }
      }

      aggByBucket.get(bucketKey)!.students.push({
        id: st.id,
        roll_no: st.roll_no || '-',
        student_name: st.student_name || 'Student',
        course_cd: st.course_cd,
        branch_cd: st.branch_cd,
        batch_cd: st.batch_cd,
        sem_cd: st.sem_cd,
        overall_pct: Number(st.overall_pct || 0),
        total_obt: Number(st.total_obt || 0),
        total_max: Number(st.total_max || 0),
        grade: st.grade,
        status: st.status,
        perExam,
        marks: st.marks || {},
        courseBucketKey: bucketKey,
      });
    }

    // Assign attendance rows strictly into linked course-branch buckets
    const activeBucketFilter =
      selectedCourseBranchParam && selectedCourseBranchParam !== 'ALL' && courseBucketMetaMap.has(selectedCourseBranchParam.toUpperCase())
        ? selectedCourseBranchParam.toUpperCase()
        : 'ALL';

    for (const r of rawAttendanceRows) {
      const bucketKey = matchCourseBucketKey(
        r.course_cd,
        r.branch_cd,
        r.sub_department_id || r.stu_department_id,
      );
      if (!bucketKey || !aggByBucket.has(bucketKey)) continue;

      const agg = aggByBucket.get(bucketKey)!;
      if (r.session_id) agg.sessionIds.add(String(r.session_id));

      const subKey = String(r.subject_id || r.subject_code || 'UNKNOWN');
      if (!agg.subjectAttMap.has(subKey)) {
        agg.subjectAttMap.set(subKey, {
          subject_id: subKey,
          subject_code: String(r.subject_code || subKey),
          subject_name: String(r.subject_name || r.subject_code || 'Subject'),
          sem_cd: String(r.sem_cd || '1').replace(/\D/g, '') || '1',
          sessionIds: new Set(),
          present: 0,
          total: 0,
        });
      }
      const subAtt = agg.subjectAttMap.get(subKey)!;
      if (r.session_id) subAtt.sessionIds.add(String(r.session_id));

      if (r.student_id) {
        const isPres = this.isPresentStatus(r.att_status, r.is_excused);
        agg.attTotal += 1;
        if (isPres) agg.attPresent += 1;
        subAtt.total += 1;
        if (isPres) subAtt.present += 1;

        const stuKey = String(r.student_id);
        if (!agg.studentAttMap.has(stuKey)) {
          agg.studentAttMap.set(stuKey, {
            id: stuKey,
            roll_no: String(r.roll_no || '-'),
            name: String(r.student_name || 'Student'),
            present: 0,
            total: 0,
          });
        }
        const sa = agg.studentAttMap.get(stuKey)!;
        sa.total += 1;
        if (isPres) sa.present += 1;

        if (activeBucketFilter === 'ALL' || activeBucketFilter === bucketKey) {
          const mKey = String(r.month_key || '');
          if (mKey) {
            if (!monthlyTrendMap.has(mKey)) {
              monthlyTrendMap.set(mKey, {
                month: mKey,
                label: String(r.month_label || mKey),
                sessionIds: new Set(),
                present: 0,
                total: 0,
              });
            }
            const mt = monthlyTrendMap.get(mKey)!;
            if (r.session_id) mt.sessionIds.add(String(r.session_id));
            mt.total += 1;
            if (isPres) mt.present += 1;
          }
        }
      }
    }

    const sortToppersDesc = (arr: any[]) =>
      [...arr]
        .sort((a, b) => b.overall_pct - a.overall_pct || b.total_obt - a.total_obt || String(a.roll_no).localeCompare(String(b.roll_no), undefined, { numeric: true }))
        .map((s, idx) => ({ rank: idx + 1, ...s }));

    // Build summaries for every linked course-branch
    const linkedCourses = Array.from(courseBucketMetaMap.values()).map((meta) => {
      const agg = aggByBucket.get(meta.key)!;
      const ranked = sortToppersDesc(agg.students);
      const pcts = ranked.map((s) => s.overall_pct);
      const marksAvgPct = pcts.length > 0 ? Number((pcts.reduce((a, b) => a + b, 0) / pcts.length).toFixed(1)) : null;
      const marksPassCount = pcts.filter((p) => p >= 40).length;
      const marksDistinctionCount = pcts.filter((p) => p >= 75).length;

      const examAvg: Record<string, number> = {};
      for (const ex of ['UT', 'MID', 'PREU', 'EXTU']) {
        const vals = ranked.map((s) => s.perExam?.[ex]?.pct).filter((v): v is number => v !== null && v !== undefined);
        if (vals.length > 0) examAvg[ex] = Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1));
      }

      const attAvgPct = agg.attTotal > 0 ? Number(((agg.attPresent / agg.attTotal) * 100).toFixed(1)) : null;
      const studentAttEntries = Array.from(agg.studentAttMap.values()).map((s) => ({
        ...s,
        attendancePct: s.total > 0 ? Number(((s.present / s.total) * 100).toFixed(1)) : 0,
      }));
      const below75Count = studentAttEntries.filter((s) => s.attendancePct < 75).length;
      const above75Count = studentAttEntries.length - below75Count;

      return {
        key: meta.key,
        label: meta.label,
        course_cd: meta.course_cd,
        course_name: meta.course_name,
        branch_cd: meta.branch_cd,
        branch_name: meta.branch_name,
        department_ids: meta.department_ids,
        isPrimaryHodLink: meta.isPrimaryHodLink,
        marks: {
          studentsEvaluated: ranked.length,
          avgPct: marksAvgPct,
          highestPct: ranked[0]?.overall_pct ?? null,
          lowestPct: ranked[ranked.length - 1]?.overall_pct ?? null,
          passRate: ranked.length > 0 ? Number(((marksPassCount / ranked.length) * 100).toFixed(1)) : 0,
          distinctionCount: marksDistinctionCount,
          examAvg,
          champion: ranked[0] || null,
          toppers: ranked.slice(0, 5),
        },
        attendance: {
          sessionsConducted: agg.sessionIds.size,
          totalRecords: agg.attTotal,
          avgPct: attAvgPct,
          studentsTracked: studentAttEntries.length,
          below75Count,
          above75Count,
        },
      };
    });

    // Active view (Overall Comparison across all linked courses OR single selected course-branch)
    const activeKeys =
      activeBucketFilter !== 'ALL' ? [activeBucketFilter] : Array.from(courseBucketMetaMap.keys());

    const activeStudents = activeKeys.flatMap((k) => aggByBucket.get(k)?.students || []);
    const activeRanked = sortToppersDesc(activeStudents);
    const activePcts = activeRanked.map((s) => s.overall_pct);
    const activeMarksAvg = activePcts.length > 0 ? Number((activePcts.reduce((a, b) => a + b, 0) / activePcts.length).toFixed(1)) : null;
    const activePassCount = activePcts.filter((p) => p >= 40).length;

    const activeSessions = activeKeys.reduce((acc, k) => acc + (aggByBucket.get(k)?.sessionIds.size || 0), 0);
    const activeAttTotal = activeKeys.reduce((acc, k) => acc + (aggByBucket.get(k)?.attTotal || 0), 0);
    const activeAttPresent = activeKeys.reduce((acc, k) => acc + (aggByBucket.get(k)?.attPresent || 0), 0);
    const activeAttAvg = activeAttTotal > 0 ? Number(((activeAttPresent / activeAttTotal) * 100).toFixed(1)) : null;

    const activeLowAttStudents: any[] = [];
    for (const k of activeKeys) {
      const meta = courseBucketMetaMap.get(k);
      for (const s of aggByBucket.get(k)?.studentAttMap.values() || []) {
        const pct = s.total > 0 ? Number(((s.present / s.total) * 100).toFixed(1)) : 0;
        if (pct < 75) {
          activeLowAttStudents.push({
            id: s.id,
            roll_no: s.roll_no,
            name: s.name,
            course_branch: meta?.label || k,
            present: s.present,
            total: s.total,
            attendancePct: pct,
          });
        }
      }
    }
    activeLowAttStudents.sort((a, b) => a.attendancePct - b.attendancePct);

    // Combine Marks + Attendance per Subject across active linked courses
    const combinedSubjMap = new Map<
      string,
      {
        subject_id: string;
        subject_code: string;
        subject_name: string;
        course_branch: string;
        sem_cd: string;
        marksObtSum: number;
        marksMaxSum: number;
        marksHighestPct: number | null;
        marksStudents: Set<string>;
        marksPassed: Set<string>;
        attSessions: number;
        attPresent: number;
        attTotal: number;
      }
    >();

    for (const k of activeKeys) {
      const agg = aggByBucket.get(k);
      const meta = courseBucketMetaMap.get(k);
      if (!agg) continue;

      for (const st of agg.students) {
        for (const [subId, exMap] of Object.entries(st.marks || {}) as Array<[string, Record<string, any>]>) {
          const sm = subjectMetaById.get(subId.toLowerCase());
          const subCode = String(sm?.code || marksReport.subjects?.find((x: any) => String(x.id) === subId)?.code || subId);
          const subName = String(sm?.name || marksReport.subjects?.find((x: any) => String(x.id) === subId)?.name || subCode);
          const key = `${subId}::${k}`;
          if (!combinedSubjMap.has(key)) {
            combinedSubjMap.set(key, {
              subject_id: subId,
              subject_code: subCode,
              subject_name: subName,
              course_branch: meta?.label || k,
              sem_cd: String(st.sem_cd || sm?.semester || '1'),
              marksObtSum: 0,
              marksMaxSum: 0,
              marksHighestPct: null,
              marksStudents: new Set(),
              marksPassed: new Set(),
              attSessions: 0,
              attPresent: 0,
              attTotal: 0,
            });
          }
          const entry = combinedSubjMap.get(key)!;
          let stSubObt = 0;
          let stSubMax = 0;
          for (const rec of Object.values(exMap || {})) {
            stSubObt += Number(rec?.obt || 0);
            stSubMax += Number(rec?.total || 0);
          }
          if (stSubMax > 0) {
            const pct = Number(((stSubObt / stSubMax) * 100).toFixed(1));
            entry.marksObtSum += stSubObt;
            entry.marksMaxSum += stSubMax;
            entry.marksStudents.add(st.id);
            if (pct >= 40) entry.marksPassed.add(st.id);
            if (entry.marksHighestPct === null || pct > entry.marksHighestPct) entry.marksHighestPct = pct;
          }
        }
      }

      for (const [subId, sa] of agg.subjectAttMap.entries()) {
        const key = `${subId}::${k}`;
        if (!combinedSubjMap.has(key)) {
          combinedSubjMap.set(key, {
            subject_id: subId,
            subject_code: sa.subject_code,
            subject_name: sa.subject_name,
            course_branch: meta?.label || k,
            sem_cd: sa.sem_cd,
            marksObtSum: 0,
            marksMaxSum: 0,
            marksHighestPct: null,
            marksStudents: new Set(),
            marksPassed: new Set(),
            attSessions: 0,
            attPresent: 0,
            attTotal: 0,
          });
        }
        const entry = combinedSubjMap.get(key)!;
        entry.attSessions += sa.sessionIds.size;
        entry.attPresent += sa.present;
        entry.attTotal += sa.total;
      }
    }

    const subjectBreakdown = Array.from(combinedSubjMap.values())
      .map((s) => ({
        subject_id: s.subject_id,
        subject_code: s.subject_code,
        subject_name: s.subject_name,
        course_branch: s.course_branch,
        sem_cd: s.sem_cd,
        studentsEvaluated: s.marksStudents.size,
        marksAvgPct: s.marksMaxSum > 0 ? Number(((s.marksObtSum / s.marksMaxSum) * 100).toFixed(1)) : null,
        marksHighestPct: s.marksHighestPct,
        marksPassRate: s.marksStudents.size > 0 ? Number(((s.marksPassed.size / s.marksStudents.size) * 100).toFixed(1)) : null,
        sessionsConducted: s.attSessions,
        attendanceAvgPct: s.attTotal > 0 ? Number(((s.attPresent / s.attTotal) * 100).toFixed(1)) : null,
      }))
      .sort((a, b) => (b.studentsEvaluated + b.sessionsConducted) - (a.studentsEvaluated + a.sessionsConducted));

    const examBenchmarks = ['UT', 'MID', 'PREU', 'EXTU']
      .map((ex) => {
        const vals = activeRanked
          .map((s) => s.perExam?.[ex]?.pct)
          .filter((v): v is number => v !== null && v !== undefined);
        if (vals.length === 0) return null;
        return {
          examType: ex,
          studentsCount: vals.length,
          avgPct: Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)),
          highestPct: Number(Math.max(...vals).toFixed(1)),
          passRate: Number(((vals.filter((v) => v >= 40).length / vals.length) * 100).toFixed(1)),
        };
      })
      .filter(Boolean);

    const attendanceTrend = Array.from(monthlyTrendMap.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-6)
      .map((m) => ({
        month: m.month,
        label: m.label,
        sessions: m.sessionIds.size,
        attendancePct: m.total > 0 ? Number(((m.present / m.total) * 100).toFixed(1)) : 0,
      }));

    return {
      success: true,
      mode: activeBucketFilter === 'ALL' ? 'OVERALL' : 'SEPARATE',
      selectedCourseKey: activeBucketFilter,
      hasMultipleCourses: linkedCourses.length > 1,
      warning: linkedCourses.length === 0 ? (scope.warning || 'No departments or courses linked to this HOD profile yet.') : undefined,
      linkedCourses,
      kpis: {
        linkedCourseCount: linkedCourses.length,
        totalStudentsEvaluated: activeRanked.length,
        marksAvgPct: activeMarksAvg,
        marksHighestPct: activeRanked[0]?.overall_pct ?? null,
        marksPassRate: activeRanked.length > 0 ? Number(((activePassCount / activeRanked.length) * 100).toFixed(1)) : 0,
        sessionsConducted: activeSessions,
        attendanceAvgPct: activeAttAvg,
        below75Count: activeLowAttStudents.length,
      },
      examBenchmarks,
      toppers: activeRanked.slice(0, 10),
      subjectBreakdown: subjectBreakdown.slice(0, 30),
      attendanceTrend,
      lowAttendanceAlerts: activeLowAttStudents.slice(0, 12),
    };
  }

  async getFacultyDashboardAnalytics(tenantSlug: string, query: any = {}, user?: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    const schema = `tenant_${slug}`;
    const ds = this.tenantSchemaService.getDataSource();
    const semFilter = String(query?.semester || query?.sem_cd || 'ALL').trim();
    const selectedSubjectId = String(query?.subjectId || query?.subject_id || '').trim();

    const [departments, subjects] = await Promise.all([
      ds.query(`SELECT id, code, branch_cd, course_cd, name, hod_user_id FROM "${schema}".departments WHERE COALESCE(is_active, true) = true ORDER BY name ASC`).catch(() => []),
      ds.query(`SELECT id, code, name, course_cd, branch_cd, department_id, semester FROM "${schema}".subjects WHERE COALESCE(is_active, true) = true ORDER BY code ASC`).catch(() =>
        ds.query(`SELECT id, code, name, course_cd, branch_cd, department_id FROM "${schema}".subjects WHERE COALESCE(is_active, true) = true ORDER BY code ASC`).catch(() => []),
      ),
    ]);

    const identity = await this.resolveTenantUserAndFaculty(schema, user);
    const fac = identity.facultyRow;
    const deptById = new Map<string, any>();
    for (const d of departments) deptById.set(String(d.id).toLowerCase(), d);

    let facDept = fac?.department_id ? deptById.get(String(fac.department_id).toLowerCase()) || null : null;
    if (!facDept && (identity.userRow?.department || user?.department)) {
      const target = String(identity.userRow?.department || user?.department || '').trim().toLowerCase();
      facDept =
        departments.find((d: any) => {
          const dn = String(d.name || '').toLowerCase();
          const dc = String(d.code || '').toLowerCase();
          return dn === target || dc === target || dn.includes(target) || target.includes(dn);
        }) || null;
    }

    const fsKeys = [
      fac?.id,
      fac?.emp_id,
      identity.resolvedEmpId,
      identity.tenantUserId,
      identity.userSub,
    ]
      .filter(Boolean)
      .map((x) => String(x));

    const assignedSubjectIdSet = new Set<string>();
    const assignedSubjectMetaMap = new Map<string, any>();

    if (fac?.subject_id) {
      assignedSubjectIdSet.add(String(fac.subject_id).toLowerCase());
    }

    if (fsKeys.length > 0) {
      const fsRows = await ds
        .query(
          `SELECT subject_id::text AS subject_id, course_cd, branch_cd, sem_cd
           FROM "${schema}".faculty_subjects
           WHERE faculty_id::text = ANY($1::text[]) AND COALESCE(is_active, true) = true`,
          [fsKeys],
        )
        .catch(() => []);
      for (const fs of fsRows) {
        if (fs.subject_id) {
          const sid = String(fs.subject_id).toLowerCase();
          assignedSubjectIdSet.add(sid);
          assignedSubjectMetaMap.set(sid, fs);
        }
      }
    }

    // Fetch raw attendance rows + raw exam_marks_bulk rows so we can accurately aggregate BOTH Faculty's Subjects AND Faculty's Department
    const [rawAttRows, rawMarkRows] = await Promise.all([
      this.queryAttendanceRowsForTenant(schema, semFilter !== 'ALL' ? semFilter : undefined),
      ds
        .query(
          `SELECT m.student_id::text AS student_id, m.subject_id::text AS subject_id,
                  COALESCE(NULLIF(sub.code, ''), m.subject_code, m.subject_id::text) AS subject_code,
                  COALESCE(sub.name, m.subject_code, 'Subject') AS subject_name,
                  sub.department_id::text AS sub_department_id,
                  m.exam_type, m.obt_marks, m.total_marks,
                  COALESCE(m.sem_cd, sub.semester::text, '1') AS sem_cd,
                  COALESCE(NULLIF(m.course_cd, ''), sub.course_cd, stu.course_cd, 'GENERAL') AS course_cd,
                  COALESCE(NULLIF(m.branch_cd, ''), sub.branch_cd, '') AS branch_cd,
                  m.marked_by::text AS marked_by,
                  COALESCE(NULLIF(TRIM(stu.registration_no), ''), NULLIF(TRIM(stu.rollno), ''), '') AS roll_no,
                  stu.name AS student_name,
                  stu.department_id::text AS stu_department_id
           FROM "${schema}".exam_marks_bulk m
           LEFT JOIN "${schema}".subjects sub ON sub.id::text = m.subject_id::text
           LEFT JOIN "${schema}".students stu ON stu.id::text = m.student_id::text
           ${semFilter !== 'ALL' ? `WHERE REGEXP_REPLACE(COALESCE(m.sem_cd::text, sub.semester::text, ''), '\\D', '', 'g') = $1` : ''}`,
          semFilter !== 'ALL' ? [semFilter.replace(/\D/g, '') || '1'] : [],
        )
        .catch(() => []),
    ]);

    const fsKeysLower = new Set(fsKeys.map((k) => k.toLowerCase()));
    for (const r of rawAttRows) {
      if (r.faculty_id && fsKeysLower.has(String(r.faculty_id).toLowerCase()) && r.subject_id) {
        assignedSubjectIdSet.add(String(r.subject_id).toLowerCase());
      }
    }
    for (const r of rawMarkRows) {
      if (r.marked_by && fsKeysLower.has(String(r.marked_by).toLowerCase()) && r.subject_id) {
        assignedSubjectIdSet.add(String(r.subject_id).toLowerCase());
      }
    }

    const subjectById = new Map<string, any>();
    for (const s of subjects) subjectById.set(String(s.id).toLowerCase(), s);

    // Helper: checks if a row belongs to Faculty's Department
    const belongsToFacDept = (deptId?: string, courseCd?: string, branchCd?: string): boolean => {
      if (!facDept) return false;
      const dLow = String(deptId || '').trim().toLowerCase();
      if (dLow && dLow === String(facDept.id).toLowerCase()) return true;
      const facCrs = String(facDept.course_cd || '').trim().toLowerCase();
      const facBr = String(facDept.branch_cd || facDept.code || '').trim().toLowerCase();
      const rCrs = String(courseCd || '').trim().toLowerCase();
      const rBr = String(branchCd || '').trim().toLowerCase();
      if (facCrs && facBr && rCrs === facCrs && (rBr === facBr || rBr === String(facDept.code || '').toLowerCase())) {
        return true;
      }
      return false;
    };

    // Aggregate per Assigned Subject + Department Overview
    const mySubjectAgg = new Map<string, {
      subject_id: string;
      subject_code: string;
      subject_name: string;
      course_cd: string;
      branch_cd: string;
      sem_cd: string;
      stuMarks: Map<string, { id: string; roll_no: string; name: string; obt: number; max: number; exams: Record<string, { obt: number; total: number; pct: number | null }> }>;
      attSessions: Set<string>;
      lastSessionDate: string | null;
      stuAtt: Map<string, { id: string; roll_no: string; name: string; present: number; total: number }>;
      attPresent: number;
      attTotal: number;
    }>();

    for (const subIdLow of assignedSubjectIdSet) {
      const subMeta = subjectById.get(subIdLow);
      const fsMeta = assignedSubjectMetaMap.get(subIdLow);
      mySubjectAgg.set(subIdLow, {
        subject_id: subMeta?.id || subIdLow,
        subject_code: String(subMeta?.code || subIdLow),
        subject_name: String(subMeta?.name || subMeta?.code || 'Subject'),
        course_cd: String(subMeta?.course_cd || fsMeta?.course_cd || facDept?.course_cd || ''),
        branch_cd: String(subMeta?.branch_cd || fsMeta?.branch_cd || facDept?.branch_cd || ''),
        sem_cd: String(subMeta?.semester || fsMeta?.sem_cd || '1'),
        stuMarks: new Map(),
        attSessions: new Set(),
        lastSessionDate: null,
        stuAtt: new Map(),
        attPresent: 0,
        attTotal: 0,
      });
    }

    const deptStuMarks = new Map<string, { id: string; roll_no: string; name: string; obt: number; max: number }>();
    const deptSessions = new Set<string>();
    const deptStuAtt = new Map<string, { present: number; total: number }>();
    let deptAttPresent = 0;
    let deptAttTotal = 0;
    const deptSubjectSet = new Set<string>();
    for (const s of subjects) {
      if (belongsToFacDept(s.department_id, s.course_cd, s.branch_cd)) {
        deptSubjectSet.add(String(s.id).toLowerCase());
      }
    }

    for (const m of rawMarkRows) {
      const subIdLow = String(m.subject_id || '').toLowerCase();
      const obt = Number(m.obt_marks || 0);
      const max = Number(m.total_marks || 0);
      const stId = String(m.student_id || '');
      const exType = String(m.exam_type || 'UT').toUpperCase();

      if (assignedSubjectIdSet.has(subIdLow)) {
        const subEntry = mySubjectAgg.get(subIdLow)!;
        if (m.subject_code && subEntry.subject_code === subIdLow) subEntry.subject_code = m.subject_code;
        if (m.subject_name && subEntry.subject_name === 'Subject') subEntry.subject_name = m.subject_name;
        if (!subEntry.stuMarks.has(stId)) {
          subEntry.stuMarks.set(stId, {
            id: stId,
            roll_no: String(m.roll_no || '-'),
            name: String(m.student_name || 'Student'),
            obt: 0,
            max: 0,
            exams: {},
          });
        }
        const sm = subEntry.stuMarks.get(stId)!;
        sm.obt += obt;
        sm.max += max;
        sm.exams[exType] = { obt, total: max, pct: max > 0 ? Number(((obt / max) * 100).toFixed(1)) : null };
      }

      if (belongsToFacDept(m.sub_department_id || m.stu_department_id, m.course_cd, m.branch_cd) || deptSubjectSet.has(subIdLow)) {
        if (!deptStuMarks.has(stId)) {
          deptStuMarks.set(stId, {
            id: stId,
            roll_no: String(m.roll_no || '-'),
            name: String(m.student_name || 'Student'),
            obt: 0,
            max: 0,
          });
        }
        const dm = deptStuMarks.get(stId)!;
        dm.obt += obt;
        dm.max += max;
      }
    }

    for (const a of rawAttRows) {
      const subIdLow = String(a.subject_id || '').toLowerCase();
      const isPres = this.isPresentStatus(a.att_status, a.is_excused);

      if (assignedSubjectIdSet.has(subIdLow)) {
        const subEntry = mySubjectAgg.get(subIdLow)!;
        if (a.session_id) subEntry.attSessions.add(String(a.session_id));
        if (a.session_date && (!subEntry.lastSessionDate || String(a.session_date) > subEntry.lastSessionDate)) {
          subEntry.lastSessionDate = String(a.session_date);
        }
        if (a.student_id) {
          subEntry.attTotal += 1;
          if (isPres) subEntry.attPresent += 1;
          const stId = String(a.student_id);
          if (!subEntry.stuAtt.has(stId)) {
            subEntry.stuAtt.set(stId, {
              id: stId,
              roll_no: String(a.roll_no || '-'),
              name: String(a.student_name || 'Student'),
              present: 0,
              total: 0,
            });
          }
          const sa = subEntry.stuAtt.get(stId)!;
          sa.total += 1;
          if (isPres) sa.present += 1;
        }
      }

      if (belongsToFacDept(a.sub_department_id || a.stu_department_id, a.course_cd, a.branch_cd) || deptSubjectSet.has(subIdLow)) {
        if (a.session_id) deptSessions.add(String(a.session_id));
        if (a.student_id) {
          deptAttTotal += 1;
          if (isPres) deptAttPresent += 1;
          const stId = String(a.student_id);
          if (!deptStuAtt.has(stId)) deptStuAtt.set(stId, { present: 0, total: 0 });
          const da = deptStuAtt.get(stId)!;
          da.total += 1;
          if (isPres) da.present += 1;
        }
      }
    }

    const mySubjects = Array.from(mySubjectAgg.values())
      .map((sub) => {
        const rankedSt = Array.from(sub.stuMarks.values())
          .filter((s) => s.max > 0)
          .map((s) => ({
            ...s,
            pct: Number(((s.obt / s.max) * 100).toFixed(1)),
          }))
          .sort((a, b) => b.pct - a.pct || b.obt - a.obt);

        const pcts = rankedSt.map((s) => s.pct);
        const avgPct = pcts.length > 0 ? Number((pcts.reduce((x, y) => x + y, 0) / pcts.length).toFixed(1)) : null;
        const examBenchmarks: Record<string, { avgPct: number; highestPct: number; count: number }> = {};
        for (const ex of ['UT', 'MID', 'PREU', 'EXTU']) {
          const vals = rankedSt.map((s) => s.exams?.[ex]?.pct).filter((v): v is number => v !== null && v !== undefined);
          if (vals.length > 0) {
            examBenchmarks[ex] = {
              avgPct: Number((vals.reduce((x, y) => x + y, 0) / vals.length).toFixed(1)),
              highestPct: Number(Math.max(...vals).toFixed(1)),
              count: vals.length,
            };
          }
        }

        const attStudents = Array.from(sub.stuAtt.values()).map((a) => ({
          ...a,
          attendancePct: a.total > 0 ? Number(((a.present / a.total) * 100).toFixed(1)) : 0,
        }));
        const lowAtt = attStudents.filter((a) => a.attendancePct < 75).sort((a, b) => a.attendancePct - b.attendancePct);

        // Merge student-level marks & attendance for subject drill-down
        const rosterMap = new Map<string, any>();
        for (const sm of rankedSt) {
          rosterMap.set(sm.id, {
            id: sm.id,
            roll_no: sm.roll_no,
            name: sm.name,
            marksObt: sm.obt,
            marksMax: sm.max,
            marksPct: sm.pct,
            exams: sm.exams,
            attPresent: 0,
            attTotal: 0,
            attendancePct: null as number | null,
          });
        }
        for (const sa of attStudents) {
          if (!rosterMap.has(sa.id)) {
            rosterMap.set(sa.id, {
              id: sa.id,
              roll_no: sa.roll_no,
              name: sa.name,
              marksObt: 0,
              marksMax: 0,
              marksPct: null,
              exams: {},
              attPresent: sa.present,
              attTotal: sa.total,
              attendancePct: sa.attendancePct,
            });
          } else {
            const r = rosterMap.get(sa.id)!;
            r.attPresent = sa.present;
            r.attTotal = sa.total;
            r.attendancePct = sa.attendancePct;
          }
        }

        const roster = Array.from(rosterMap.values()).sort(
          (a, b) => (b.marksPct ?? -1) - (a.marksPct ?? -1) || (b.attendancePct ?? -1) - (a.attendancePct ?? -1),
        );

        return {
          subject_id: sub.subject_id,
          subject_code: sub.subject_code,
          subject_name: sub.subject_name,
          course_cd: sub.course_cd,
          branch_cd: sub.branch_cd,
          sem_cd: sub.sem_cd,
          marks: {
            studentsEvaluated: rankedSt.length,
            avgPct,
            highestPct: rankedSt[0]?.pct ?? null,
            lowestPct: rankedSt[rankedSt.length - 1]?.pct ?? null,
            passRate: rankedSt.length > 0 ? Number(((rankedSt.filter((s) => s.pct >= 40).length / rankedSt.length) * 100).toFixed(1)) : 0,
            distinctionCount: rankedSt.filter((s) => s.pct >= 75).length,
            examBenchmarks,
            toppers: rankedSt.slice(0, 5),
          },
          attendance: {
            sessionsConducted: sub.attSessions.size,
            avgAttendancePct: sub.attTotal > 0 ? Number(((sub.attPresent / sub.attTotal) * 100).toFixed(1)) : null,
            studentsTracked: attStudents.length,
            below75Count: lowAtt.length,
            above75Count: attStudents.length - lowAtt.length,
            lastSessionDate: sub.lastSessionDate,
            lowAttendanceStudents: lowAtt.slice(0, 10),
          },
          studentRoster: roster.slice(0, 120),
        };
      })
      .sort((a, b) => (b.marks.studentsEvaluated + b.attendance.sessionsConducted) - (a.marks.studentsEvaluated + a.attendance.sessionsConducted));

    // Department Toppers & Summary
    const deptRanked = Array.from(deptStuMarks.values())
      .filter((s) => s.max > 0)
      .map((s) => {
        const pct = Number(((s.obt / s.max) * 100).toFixed(1));
        const att = deptStuAtt.get(s.id);
        const attPct = att && att.total > 0 ? Number(((att.present / att.total) * 100).toFixed(1)) : null;
        return {
          ...s,
          overall_pct: pct,
          attendancePct: attPct,
        };
      })
      .sort((a, b) => b.overall_pct - a.overall_pct || b.obt - a.obt)
      .map((s, idx) => ({ rank: idx + 1, ...s }));

    const deptPcts = deptRanked.map((s) => s.overall_pct);
    const deptBelow75Count = Array.from(deptStuAtt.values()).filter(
      (a) => a.total > 0 && (a.present / a.total) * 100 < 75,
    ).length;

    const selectedSub =
      (selectedSubjectId
        ? mySubjects.find((s) => String(s.subject_id).toLowerCase() === selectedSubjectId.toLowerCase())
        : null) || mySubjects[0] || null;

    return {
      success: true,
      faculty: {
        id: fac?.id || identity.tenantUserId,
        name: fac?.name || identity.userRow?.name || user?.name || 'Faculty',
        emp_id: identity.resolvedEmpId || '',
        designation: fac?.designation || 'Faculty',
        department_id: facDept?.id || null,
        department_name: facDept?.name || identity.userRow?.department || 'Department',
        department_code: facDept?.code || '',
      },
      departmentSummary: {
        department_id: facDept?.id || null,
        department_name: facDept?.name || identity.userRow?.department || 'Assigned Department',
        course_cd: facDept?.course_cd || '',
        branch_cd: facDept?.branch_cd || facDept?.code || '',
        totalSubjectsInDept: deptSubjectSet.size,
        studentsEvaluated: deptRanked.length,
        marksAvgPct: deptPcts.length > 0 ? Number((deptPcts.reduce((a, b) => a + b, 0) / deptPcts.length).toFixed(1)) : null,
        marksHighestPct: deptRanked[0]?.overall_pct ?? null,
        marksPassRate: deptRanked.length > 0 ? Number(((deptRanked.filter((s) => s.overall_pct >= 40).length / deptRanked.length) * 100).toFixed(1)) : 0,
        sessionsConducted: deptSessions.size,
        attendanceAvgPct: deptAttTotal > 0 ? Number(((deptAttPresent / deptAttTotal) * 100).toFixed(1)) : null,
        studentsTrackedAttendance: deptStuAtt.size,
        below75Count: deptBelow75Count,
        toppers: deptRanked.slice(0, 5),
      },
      mySubjectsCount: mySubjects.length,
      mySubjects,
      selectedSubjectDetail: selectedSub,
    };
  }

  async getStudentDashboardAnalytics(tenantSlug: string, query: any = {}, user?: any) {
    const slug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
    const schema = `tenant_${slug}`;
    const ds = this.tenantSchemaService.getDataSource();

    const userSub = String(user?.sub || user?.userId || user?.id || '').trim();
    const userEmail = String(user?.email || '').trim();
    const userRoll = String(user?.rollno || user?.registration_no || '').trim();

    const stuRows = await ds
      .query(
        `SELECT DISTINCT ON (s.id)
                s.id::text AS id, s.rollno, s.registration_no, s.name, s.course_cd, s.batch_cd, s.department_id::text AS department_id,
                COALESCE(sa.course_code, c.name, s.course_cd) AS course_name,
                COALESCE(sa.branch_name, d.name, d.branch_cd, '') AS branch_name,
                COALESCE(d.branch_cd, d.code, '') AS branch_cd,
                COALESCE(sa.batch_code, s.batch_cd, s.admission_year::text, '') AS batch_name
         FROM "${schema}".students s
         LEFT JOIN "${schema}".users u ON u.id::text = s.user_id::text
         LEFT JOIN "${schema}".student_admissions sa ON sa.student_id::text = s.id::text
         LEFT JOIN "${schema}".departments d ON d.id::text = s.department_id::text
         LEFT JOIN "${schema}".courses c ON (c.course_cd::text = s.course_cd::text OR c.code::text = s.course_cd::text)
         WHERE ($1 <> '' AND (s.user_id::text = $1 OR s.id::text = $1 OR LOWER(COALESCE(s.rollno, '')) = LOWER($1) OR LOWER(COALESCE(s.registration_no, '')) = LOWER($1)))
            OR ($2 <> '' AND LOWER(COALESCE(u.email, '')) = LOWER($2))
            OR ($3 <> '' AND (LOWER(COALESCE(s.rollno, '')) = LOWER($3) OR LOWER(COALESCE(s.registration_no, '')) = LOWER($3)))
         LIMIT 1`,
        [userSub, userEmail, userRoll],
      )
      .catch(() => []);

    const me = stuRows[0] || null;
    if (!me) {
      return {
        success: true,
        warning: 'Could not resolve your student academic profile in this institution.',
        student: null,
        kpis: {
          myOverallPct: null,
          myRank: null,
          cohortSize: 0,
          percentile: null,
          topperPct: null,
          classAvgPct: null,
          attendancePct: null,
          classesAttended: 0,
          classesConducted: 0,
          subjectsEvaluated: 0,
        },
        toppers: [],
        examComparison: [],
        subjectComparison: [],
        attendanceMonthlyTrend: [],
      };
    }

    const semFilter = String(query?.semester || query?.sem_cd || 'ALL').replace(/\D/g, '').trim();
    const cohortCourse = String(me.course_cd || '').trim();

    // Fetch course-level marks (both from exam_marks_bulk and online student_results fallback) so student gets real rank + topper benchmark
    const cohortMarkRows = await ds
      .query(
        `SELECT m.student_id::text AS student_id, m.subject_id::text AS subject_id,
                COALESCE(NULLIF(sub.code, ''), m.subject_code, m.subject_id::text) AS subject_code,
                COALESCE(sub.name, m.subject_code, 'Subject') AS subject_name,
                m.exam_type, m.obt_marks, m.total_marks,
                COALESCE(m.sem_cd, sub.semester::text, '1') AS sem_cd,
                COALESCE(NULLIF(m.course_cd, ''), s.course_cd, 'GENERAL') AS course_cd,
                COALESCE(NULLIF(m.branch_cd, ''), '') AS branch_cd,
                s.name AS student_name,
                COALESCE(NULLIF(TRIM(s.registration_no), ''), NULLIF(TRIM(s.rollno), ''), '') AS roll_no
         FROM "${schema}".exam_marks_bulk m
         JOIN "${schema}".students s ON s.id::text = m.student_id::text
         LEFT JOIN "${schema}".subjects sub ON sub.id::text = m.subject_id::text
         WHERE ($1 = '' OR LOWER(COALESCE(m.course_cd, s.course_cd, '')) = LOWER($1))
           ${semFilter ? `AND REGEXP_REPLACE(COALESCE(m.sem_cd::text, sub.semester::text, ''), '\\D', '', 'g') = $2` : ''}`,
        semFilter ? [cohortCourse, semFilter] : [cohortCourse],
      )
      .catch(() => []);

    // Fallback: include online evaluated student_results if exam_marks_bulk has no rows for this student
    let myOnlineRows: any[] = [];
    if (cohortMarkRows.filter((r: any) => r.student_id === String(me.id)).length === 0) {
      myOnlineRows = await ds
        .query(
          `SELECT sr.student_id::text AS student_id,
                  COALESCE(ep.subject_id::text, ep.id::text) AS subject_id,
                  COALESCE(sub.code, ep.title, 'EXAM') AS subject_code,
                  COALESCE(sub.name, ep.title, 'Assessment') AS subject_name,
                  UPPER(COALESCE(ep.exam_type, 'EXTU')) AS exam_type,
                  COALESCE(sr.marks_obtained, 0) AS obt_marks,
                  COALESCE(NULLIF(ep.max_marks, 0), 100) AS total_marks,
                  COALESCE(ep.semester::text, '1') AS sem_cd,
                  COALESCE(s.course_cd, ep.course_cd, 'GENERAL') AS course_cd,
                  COALESCE(ep.branch_cd, '') AS branch_cd,
                  s.name AS student_name,
                  COALESCE(NULLIF(TRIM(s.registration_no), ''), NULLIF(TRIM(s.rollno), ''), '') AS roll_no
           FROM "${schema}".student_results sr
           JOIN "${schema}".students s ON s.id::text = sr.student_id::text
           LEFT JOIN "${schema}".examination_papers ep ON ep.id::text = sr.paper_id::text
           LEFT JOIN "${schema}".subjects sub ON sub.id::text = ep.subject_id::text
           WHERE (sr.eval_status = 'EVALUATED' OR sr.marks_obtained IS NOT NULL)
             AND ($1 = '' OR LOWER(COALESCE(s.course_cd, ep.course_cd, '')) = LOWER($1))`,
          [cohortCourse],
        )
        .catch(() => []);
    }

    const activeMarkRows = cohortMarkRows.length > 0 ? cohortMarkRows : myOnlineRows;

    // Aggregate per student in cohort + per subject + per exam type
    const stuAggMap = new Map<
      string,
      { id: string; name: string; course_cd: string; branch_cd: string; obt: number; max: number; subjects: Set<string>; perExam: Record<string, { obt: number; total: number }> }
    >();
    const subjCohortMap = new Map<
      string,
      {
        subject_id: string;
        subject_code: string;
        subject_name: string;
        sem_cd: string;
        perStudent: Map<string, { obt: number; max: number; exams: Record<string, { obt: number; total: number; pct: number | null }> }>;
      }
    >();

    for (const r of activeMarkRows) {
      const stId = String(r.student_id);
      const obt = Number(r.obt_marks || 0);
      const max = Number(r.total_marks || 0);
      const ex = String(r.exam_type || 'UT').toUpperCase();
      const subId = String(r.subject_id || r.subject_code);

      if (!stuAggMap.has(stId)) {
        stuAggMap.set(stId, {
          id: stId,
          name: String(r.student_name || 'Student'),
          course_cd: String(r.course_cd || me.course_cd || ''),
          branch_cd: String(r.branch_cd || ''),
          obt: 0,
          max: 0,
          subjects: new Set(),
          perExam: {},
        });
      }
      const stEntry = stuAggMap.get(stId)!;
      stEntry.obt += obt;
      stEntry.max += max;
      stEntry.subjects.add(subId);
      if (!stEntry.perExam[ex]) stEntry.perExam[ex] = { obt: 0, total: 0 };
      stEntry.perExam[ex].obt += obt;
      stEntry.perExam[ex].total += max;

      if (!subjCohortMap.has(subId)) {
        subjCohortMap.set(subId, {
          subject_id: subId,
          subject_code: String(r.subject_code || subId),
          subject_name: String(r.subject_name || r.subject_code || 'Subject'),
          sem_cd: String(r.sem_cd || '1').replace(/\D/g, '') || '1',
          perStudent: new Map(),
        });
      }
      const subCohort = subjCohortMap.get(subId)!;
      if (!subCohort.perStudent.has(stId)) {
        subCohort.perStudent.set(stId, { obt: 0, max: 0, exams: {} });
      }
      const scStu = subCohort.perStudent.get(stId)!;
      scStu.obt += obt;
      scStu.max += max;
      scStu.exams[ex] = { obt, total: max, pct: max > 0 ? Number(((obt / max) * 100).toFixed(1)) : null };
    }

    const rankedCohort = Array.from(stuAggMap.values())
      .filter((s) => s.max > 0)
      .map((s) => ({
        ...s,
        overall_pct: Number(((s.obt / s.max) * 100).toFixed(1)),
      }))
      .sort((a, b) => b.overall_pct - a.overall_pct || b.obt - a.obt)
      .map((s, idx) => ({
        rank: idx + 1,
        id: s.id,
        student_name: s.name,
        course_cd: s.course_cd,
        branch_cd: s.branch_cd,
        overall_pct: s.overall_pct,
        total_obt: s.obt,
        total_max: s.max,
        subjectsCount: s.subjects.size,
        perExam: s.perExam,
        isMe: s.id === String(me.id),
      }));

    const myEntry = rankedCohort.find((s) => s.isMe) || null;
    const cohortPcts = rankedCohort.map((s) => s.overall_pct);
    const classAvgPct =
      cohortPcts.length > 0 ? Number((cohortPcts.reduce((a, b) => a + b, 0) / cohortPcts.length).toFixed(1)) : null;
    const topperEntry = rankedCohort[0] || null;
    const myRank = myEntry?.rank ?? null;
    const cohortSize = rankedCohort.length;
    const percentile =
      myRank && cohortSize > 1
        ? Number((((cohortSize - myRank) / (cohortSize - 1)) * 100).toFixed(1))
        : myRank === 1 && cohortSize === 1
          ? 100
          : null;

    // Fetch student's own PostgreSQL attendance rows
    const myAttRows = await ds
      .query(
        `SELECT ses.id::text AS session_id,
                ses.subject_id::text AS subject_id,
                COALESCE(NULLIF(sub.code, ''), ses.subject_id::text) AS subject_code,
                COALESCE(sub.name, sub.code, 'Subject') AS subject_name,
                COALESCE(ses.sem_cd::text, sub.semester::text, '1') AS sem_cd,
                TO_CHAR(ses.session_date, 'YYYY-MM') AS month_key,
                TO_CHAR(ses.session_date, 'Mon YY') AS month_label,
                UPPER(COALESCE(ar.status, '')) AS att_status,
                COALESCE(ar.is_excused, false) AS is_excused
         FROM "${schema}".attendance_records ar
         JOIN "${schema}".attendance_sessions ses ON ses.id::text = ar.session_id::text
         LEFT JOIN "${schema}".subjects sub ON sub.id::text = ses.subject_id::text
         WHERE ar.student_id::text = $1
           AND COALESCE(ses.is_cancelled, false) = false
           ${semFilter ? `AND REGEXP_REPLACE(COALESCE(ses.sem_cd::text, sub.semester::text, ''), '\\D', '', 'g') = $2` : ''}`,
        semFilter ? [String(me.id), semFilter] : [String(me.id)],
      )
      .catch(() => []);

    const myAttBySubj = new Map<string, { code: string; name: string; sem_cd: string; present: number; total: number }>();
    const myAttMonthly = new Map<string, { month: string; label: string; present: number; total: number }>();
    let myTotalAttPresent = 0;
    let myTotalAttTotal = 0;

    for (const a of myAttRows) {
      const isPres = this.isPresentStatus(a.att_status, a.is_excused);
      myTotalAttTotal += 1;
      if (isPres) myTotalAttPresent += 1;

      const subKey = String(a.subject_id || a.subject_code || 'GEN');
      if (!myAttBySubj.has(subKey)) {
        myAttBySubj.set(subKey, {
          code: String(a.subject_code || subKey),
          name: String(a.subject_name || a.subject_code || 'Subject'),
          sem_cd: String(a.sem_cd || '1').replace(/\D/g, '') || '1',
          present: 0,
          total: 0,
        });
      }
      const sEntry = myAttBySubj.get(subKey)!;
      sEntry.total += 1;
      if (isPres) sEntry.present += 1;

      if (a.month_key) {
        const mKey = String(a.month_key);
        if (!myAttMonthly.has(mKey)) {
          myAttMonthly.set(mKey, { month: mKey, label: String(a.month_label || mKey), present: 0, total: 0 });
        }
        const mEntry = myAttMonthly.get(mKey)!;
        mEntry.total += 1;
        if (isPres) mEntry.present += 1;
      }
    }

    // Per-exam comparison (Student vs Class Avg vs Topper)
    const examComparison = ['UT', 'MID', 'PREU', 'EXTU']
      .map((ex) => {
        const stuVals: number[] = [];
        let myObt: number | null = null;
        let myMax: number | null = null;
        let myPct: number | null = null;

        for (const s of rankedCohort) {
          const rec = s.perExam?.[ex];
          if (rec && rec.total > 0) {
            const p = Number(((rec.obt / rec.total) * 100).toFixed(1));
            stuVals.push(p);
            if (s.isMe) {
              myObt = rec.obt;
              myMax = rec.total;
              myPct = p;
            }
          }
        }
        if (stuVals.length === 0) return null;
        return {
          examType: ex,
          myObt,
          myMax,
          myPct,
          classAvgPct: Number((stuVals.reduce((a, b) => a + b, 0) / stuVals.length).toFixed(1)),
          topperPct: Number(Math.max(...stuVals).toFixed(1)),
        };
      })
      .filter(Boolean);

    // Subject-by-subject comparison (Student vs Class Avg vs Topper + Subject Attendance)
    const allSubIds = new Set<string>([
      ...Array.from(subjCohortMap.keys()).filter((k) => subjCohortMap.get(k)!.perStudent.has(String(me.id))),
      ...Array.from(myAttBySubj.keys()),
    ]);

    const subjectComparison = Array.from(allSubIds).map((subId) => {
      const cohortSub = subjCohortMap.get(subId);
      const attSub = myAttBySubj.get(subId);

      let myMarksPct: number | null = null;
      let myMarksObt = 0;
      let myMarksMax = 0;
      let myExams: Record<string, { obt: number; total: number; pct: number | null }> = {};
      let subjAvgPct: number | null = null;
      let subjTopperPct: number | null = null;

      if (cohortSub) {
        const stuPcts: number[] = [];
        for (const [stId, sc] of cohortSub.perStudent.entries()) {
          if (sc.max > 0) {
            const p = Number(((sc.obt / sc.max) * 100).toFixed(1));
            stuPcts.push(p);
            if (stId === String(me.id)) {
              myMarksObt = sc.obt;
              myMarksMax = sc.max;
              myMarksPct = p;
              myExams = sc.exams;
            }
          }
        }
        if (stuPcts.length > 0) {
          subjAvgPct = Number((stuPcts.reduce((a, b) => a + b, 0) / stuPcts.length).toFixed(1));
          subjTopperPct = Number(Math.max(...stuPcts).toFixed(1));
        }
      }

      const { grade, status } = this.computeGradeAndStatus(myMarksPct);
      const attPct = attSub && attSub.total > 0 ? Number(((attSub.present / attSub.total) * 100).toFixed(1)) : null;

      return {
        subject_id: subId,
        subject_code: cohortSub?.subject_code || attSub?.code || subId,
        subject_name: cohortSub?.subject_name || attSub?.name || 'Subject',
        sem_cd: cohortSub?.sem_cd || attSub?.sem_cd || '1',
        myMarksObt,
        myMarksMax,
        myMarksPct,
        classAvgPct: subjAvgPct,
        subjectTopperPct: subjTopperPct,
        grade,
        status,
        exams: myExams,
        classesAttended: attSub?.present || 0,
        classesConducted: attSub?.total || 0,
        attendancePct: attPct,
      };
    });

    const toppers = rankedCohort.slice(0, 5).map((t) => ({
      rank: t.rank,
      student_name: t.isMe ? `${t.student_name} (You)` : t.student_name,
      course_cd: t.course_cd,
      branch_cd: t.branch_cd,
      overall_pct: t.overall_pct,
      subjectsCount: t.subjectsCount,
      isMe: t.isMe,
    }));

    return {
      success: true,
      student: {
        id: me.id,
        name: me.name,
        reg_no: resolvePrimaryRegNo(me),
        roll_no: resolvePrimaryRegNo(me),
        registration_no: me.registration_no || '',
        course_cd: me.course_cd || '',
        course_name: me.course_name || me.course_cd || '',
        branch_name: me.branch_name || '',
        batch_name: me.batch_name || me.batch_cd || '',
      },
      kpis: {
        myOverallPct: myEntry?.overall_pct ?? null,
        myTotalObt: myEntry?.total_obt ?? 0,
        myTotalMax: myEntry?.total_max ?? 0,
        myRank,
        cohortSize,
        percentile,
        topperPct: topperEntry?.overall_pct ?? null,
        topperName: topperEntry?.isMe ? `${topperEntry.student_name} (You)` : topperEntry?.student_name || null,
        classAvgPct,
        attendancePct: myTotalAttTotal > 0 ? Number(((myTotalAttPresent / myTotalAttTotal) * 100).toFixed(1)) : null,
        classesAttended: myTotalAttPresent,
        classesConducted: myTotalAttTotal,
        subjectsEvaluated: subjectComparison.filter((s) => s.myMarksPct !== null).length,
      },
      toppers,
      examComparison,
      subjectComparison,
      attendanceMonthlyTrend: Array.from(myAttMonthly.values())
        .sort((a, b) => a.month.localeCompare(b.month))
        .slice(-6)
        .map((m) => ({
          month: m.month,
          label: m.label,
          attendancePct: m.total > 0 ? Number(((m.present / m.total) * 100).toFixed(1)) : 0,
        })),
    };
  }
}

