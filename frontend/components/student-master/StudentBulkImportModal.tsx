'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';

interface CollegeOption {
  id: string;
  code?: string;
  colg_cd?: string;
  name: string;
  slug: string;
}

interface CourseOption {
  id: string;
  code: string;
  course_cd: string;
  name: string;
  academic_system?: string;
}

interface BranchOption {
  id: string;
  code: string;
  branch_cd: string;
  name: string;
  course_cd?: string;
}

interface BatchOption {
  id: string;
  code: string;
  batch_cd: string;
  name: string;
  year: string;
  course_cd?: string;
}

export interface StudentImportGridRow {
  rowNum: number;
  sNo: number;
  collegeCode: string;
  courseCode: string;
  branchCode: string;
  batchCode: string;
  hasExplicitCollege?: boolean;
  hasExplicitCourse?: boolean;
  hasExplicitBranch?: boolean;
  hasExplicitBatch?: boolean;
  registrationNo: string;
  rollNo: string;
  firstName: string;
  middleName: string;
  lastName: string;
  name: string;
  mobileNumber: string;
  emailAddress: string;
  residencyCode: 'H' | 'D' | 'R';
  residencyType: string;
  mode: string;
  professionalPhase: string;
  isValid: boolean;
  validationError?: string;
}

interface StudentBulkImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiBase: string;
  colleges: CollegeOption[];
  initialCollegeCode?: string;
  initialCourseCode?: string;
  initialBranchCode?: string;
  initialBatchCode?: string;
  activeTenantSlug: string;
  onImportSuccess: () => void;
}

export default function StudentBulkImportModal({
  isOpen,
  onClose,
  apiBase,
  colleges,
  initialCollegeCode,
  initialCourseCode,
  initialBranchCode,
  initialBatchCode,
  activeTenantSlug,
  onImportSuccess,
}: StudentBulkImportModalProps) {
  const [targetCollege, setTargetCollege] = useState('');
  const [targetCourse, setTargetCourse] = useState('');
  const [targetBranch, setTargetBranch] = useState('');
  const [targetBatch, setTargetBatch] = useState('');

  const [coursesList, setCoursesList] = useState<CourseOption[]>([]);
  const [branchesList, setBranchesList] = useState<BranchOption[]>([]);
  const [batchesList, setBatchesList] = useState<BatchOption[]>([]);

  const [loadingCourses, setLoadingCourses] = useState(false);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [loadingBatches, setLoadingBatches] = useState(false);

  const [fileName, setFileName] = useState('');
  const [parsedRows, setParsedRows] = useState<StudentImportGridRow[]>([]);
  const [parsingFile, setParsingFile] = useState(false);
  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [importingBulk, setImportingBulk] = useState(false);
  const [overrideSheetCohortWithCascade, setOverrideSheetCohortWithCascade] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [importResult, setImportResult] = useState<{
    success: boolean;
    total: number;
    createdCount: number;
    updatedCount: number;
    failedCount: number;
    failed: any[];
  } | null>(null);

  const selectedCollegeObj = useMemo(
    () =>
      colleges.find(
        (c) =>
          String(c.code || '').toLowerCase() === targetCollege.toLowerCase() ||
          String(c.colg_cd || '').toLowerCase() === targetCollege.toLowerCase() ||
          String(c.slug || '').toLowerCase() === targetCollege.toLowerCase() ||
          String(c.id || '').toLowerCase() === targetCollege.toLowerCase(),
      ) || colleges[0],
    [colleges, targetCollege],
  );

  const currentSlug = useMemo(
    () => selectedCollegeObj?.slug || activeTenantSlug || 'srms-cet-bareilly',
    [selectedCollegeObj, activeTenantSlug],
  );

  const selectedCourseObj = useMemo(
    () => coursesList.find((c) => c.course_cd === targetCourse || c.code === targetCourse || c.id === targetCourse) || null,
    [coursesList, targetCourse],
  );
  const selectedBranchObj = useMemo(
    () => branchesList.find((b) => b.branch_cd === targetBranch || b.code === targetBranch || b.id === targetBranch) || null,
    [branchesList, targetBranch],
  );
  const selectedBatchObj = useMemo(
    () => batchesList.find((b) => b.batch_cd === targetBatch || b.code === targetBatch || b.year === targetBatch || b.id === targetBatch) || null,
    [batchesList, targetBatch],
  );

  const getHeaders = useCallback((slug: string, isJson = false): Record<string, string> => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
    const h: Record<string, string> = { 'x-tenant-slug': slug };
    if (token) h['Authorization'] = `Bearer ${token}`;
    if (isJson) h['Content-Type'] = 'application/json';
    return h;
  }, []);

  const loadBatchesForCourseBranch = useCallback(
    async (slug: string, courseCd: string, branchCd: string, preferredBatch?: string) => {
      if (!slug || !courseCd) {
        setBatchesList([]);
        setTargetBatch('');
        return;
      }
      setLoadingBatches(true);
      try {
        const headers = getHeaders(slug);
        let res = await fetch(
          `${apiBase}/college-master/batches?tenant=${encodeURIComponent(slug)}&course_cd=${encodeURIComponent(courseCd)}${branchCd ? `&branch_cd=${encodeURIComponent(branchCd)}` : ''}`,
          { headers, cache: 'no-store' },
        );
        let json = res.ok ? await res.json().catch(() => ({ data: [] })) : { data: [] };
        let rawList: any[] = Array.isArray(json) ? json : json.data || [];

        // If branch-filtered batch list is empty, fall back to course-level batches
        if (rawList.length === 0 && branchCd) {
          res = await fetch(
            `${apiBase}/college-master/batches?tenant=${encodeURIComponent(slug)}&course_cd=${encodeURIComponent(courseCd)}`,
            { headers, cache: 'no-store' },
          );
          json = res.ok ? await res.json().catch(() => ({ data: [] })) : { data: [] };
          rawList = Array.isArray(json) ? json : json.data || [];
        }

        const seen = new Set<string>();
        const mapped: BatchOption[] = [];
        for (const b of rawList) {
          if (!b || b.is_active === false) continue;
          const bCode = String(b.batch_cd || b.code || b.year || b.id || '').trim();
          const bYear = String(b.year || b.name?.match?.(/20\d\d/)?.[0] || b.code?.match?.(/20\d\d/)?.[0] || '').trim();
          const dedupKey = `${bCode.toLowerCase()}::${bYear}`;
          if (!bCode || seen.has(dedupKey)) continue;
          seen.add(dedupKey);
          const displayName = b.name && !String(b.name).startsWith('B20')
            ? String(b.name).trim()
            : bYear
            ? `${bYear} Batch`
            : `Batch ${bCode}`;
          mapped.push({
            id: String(b.id || bCode),
            code: bCode,
            batch_cd: bCode,
            name: displayName,
            year: bYear,
            course_cd: b.course_cd ? String(b.course_cd) : courseCd,
          });
        }
        mapped.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
        setBatchesList(mapped);

        if (mapped.length > 0) {
          const cleanPref = String(preferredBatch || '').replace(/['"]/g, '').trim().toLowerCase();
          const matched = cleanPref
            ? mapped.find(
                (m) =>
                  m.batch_cd.toLowerCase() === cleanPref ||
                  m.code.toLowerCase() === cleanPref ||
                  m.year.toLowerCase() === cleanPref ||
                  m.id.toLowerCase() === cleanPref,
              )
            : null;
          setTargetBatch((matched || mapped[0]).batch_cd);
        } else {
          setTargetBatch('');
        }
      } catch {
        setBatchesList([]);
        setTargetBatch('');
      } finally {
        setLoadingBatches(false);
      }
    },
    [apiBase, getHeaders],
  );

  const loadBranchesForCourse = useCallback(
    async (slug: string, courseCd: string, preferredBranch?: string, preferredBatch?: string) => {
      if (!slug || !courseCd) {
        setBranchesList([]);
        setTargetBranch('');
        setBatchesList([]);
        setTargetBatch('');
        return;
      }
      setLoadingBranches(true);
      try {
        const res = await fetch(
          `${apiBase}/college-master/branches?tenant=${encodeURIComponent(slug)}&course_cd=${encodeURIComponent(courseCd)}`,
          { headers: getHeaders(slug), cache: 'no-store' },
        );
        const json = res.ok ? await res.json().catch(() => ({ data: [] })) : { data: [] };
        const rawList: any[] = Array.isArray(json) ? json : json.data || [];
        const seen = new Set<string>();
        const mapped: BranchOption[] = [];
        for (const b of rawList) {
          if (!b || b.is_active === false) continue;
          const bCode = String(b.branch_cd || b.code || b.id || '').trim();
          let bName = String(b.name || b.branch_name || '').trim();
          if (!bName || bName === '-' || bName.toLowerCase() === 'null' || bName.toLowerCase() === 'undefined') {
            bName = 'Core Branch';
          }
          const dedupKey = `${bCode.toLowerCase()}::${bName.toLowerCase()}`;
          if (!bCode || seen.has(dedupKey)) continue;
          seen.add(dedupKey);
          mapped.push({
            id: String(b.id || bCode),
            code: bCode,
            branch_cd: bCode,
            name: bName,
            course_cd: b.course_cd ? String(b.course_cd) : courseCd,
          });
        }
        const finalBranches =
          mapped.length > 0
            ? mapped
            : [{ id: '1', code: '1', branch_cd: '1', name: 'Core Branch', course_cd: courseCd }];
        setBranchesList(finalBranches);

        const cleanPref = String(preferredBranch || '').replace(/['"]/g, '').trim().toLowerCase();
        const matched = cleanPref
          ? finalBranches.find(
              (m) =>
                m.branch_cd.toLowerCase() === cleanPref ||
                m.code.toLowerCase() === cleanPref ||
                m.id.toLowerCase() === cleanPref,
            )
          : null;
        const resolvedBranch = (matched || finalBranches[0]).branch_cd;
        setTargetBranch(resolvedBranch);
        await loadBatchesForCourseBranch(slug, courseCd, resolvedBranch, preferredBatch);
      } catch {
        const fallback = [{ id: '1', code: '1', branch_cd: '1', name: 'Core Branch', course_cd: courseCd }];
        setBranchesList(fallback);
        setTargetBranch('1');
        await loadBatchesForCourseBranch(slug, courseCd, '1', preferredBatch);
      } finally {
        setLoadingBranches(false);
      }
    },
    [apiBase, getHeaders, loadBatchesForCourseBranch],
  );

  const loadCoursesForCollege = useCallback(
    async (slug: string, preferredCourse?: string, preferredBranch?: string, preferredBatch?: string) => {
      if (!slug) return;
      setLoadingCourses(true);
      try {
        const res = await fetch(`${apiBase}/college-master/courses?tenant=${encodeURIComponent(slug)}`, {
          headers: getHeaders(slug),
          cache: 'no-store',
        });
        const json = res.ok ? await res.json().catch(() => ({ data: [] })) : { data: [] };
        const rawList: any[] = Array.isArray(json) ? json : json.data || [];
        const seen = new Set<string>();
        const mapped: CourseOption[] = [];
        for (const c of rawList) {
          if (!c || c.is_active === false) continue;
          const cCode = String(c.course_cd || c.code || c.id || '').trim();
          if (!cCode || seen.has(cCode.toLowerCase())) continue;
          seen.add(cCode.toLowerCase());
          mapped.push({
            id: String(c.id || cCode),
            code: cCode,
            course_cd: cCode,
            name: String(c.name || c.course_name || `Course ${cCode}`).trim(),
            academic_system: c.academic_system,
          });
        }
        mapped.sort((a, b) => {
          const na = Number(a.course_cd);
          const nb = Number(b.course_cd);
          if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
          return a.name.localeCompare(b.name);
        });

        setCoursesList(mapped);
        if (mapped.length > 0) {
          const cleanPref = String(preferredCourse || '').replace(/['"]/g, '').trim().toLowerCase();
          const matched = cleanPref
            ? mapped.find(
                (m) =>
                  m.course_cd.toLowerCase() === cleanPref ||
                  m.code.toLowerCase() === cleanPref ||
                  m.id.toLowerCase() === cleanPref,
              )
            : null;
          const resolvedCourse = (matched || mapped[0]).course_cd;
          setTargetCourse(resolvedCourse);
          await loadBranchesForCourse(slug, resolvedCourse, preferredBranch, preferredBatch);
        } else {
          setTargetCourse('');
          setBranchesList([]);
          setTargetBranch('');
          setBatchesList([]);
          setTargetBatch('');
        }
      } catch {
        setCoursesList([]);
      } finally {
        setLoadingCourses(false);
      }
    },
    [apiBase, getHeaders, loadBranchesForCourse],
  );

  // Initialize cascading when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setFeedback(null);
    setImportResult(null);
    setFileName('');
    setParsedRows([]);

    const cleanCol = String(initialCollegeCode || '').replace(/['"]/g, '').trim();
    const matchedCol =
      colleges.find(
        (c) =>
          (cleanCol &&
            cleanCol !== 'all' &&
            (c.code === cleanCol || c.colg_cd === cleanCol || c.slug === cleanCol || c.id === cleanCol)) ||
          (!cleanCol && (c.slug === activeTenantSlug || c.code === activeTenantSlug)),
      ) || colleges[0];

    const initColCode = String(matchedCol?.colg_cd || matchedCol?.code || matchedCol?.slug || cleanCol || '1');
    const initSlug = matchedCol?.slug || activeTenantSlug || 'srms-cet-bareilly';
    setTargetCollege(initColCode);

    const initCrs = initialCourseCode && initialCourseCode !== 'all' ? initialCourseCode : undefined;
    const initBr = initialBranchCode && initialBranchCode !== 'all' ? initialBranchCode : undefined;
    const initBat = initialBatchCode && initialBatchCode !== 'all' ? initialBatchCode : undefined;
    loadCoursesForCollege(initSlug, initCrs, initBr, initBat);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const handleCollegeSelect = async (newColVal: string) => {
    setTargetCollege(newColVal);
    const colObj = colleges.find(
      (c) =>
        String(c.code || '') === newColVal ||
        String(c.colg_cd || '') === newColVal ||
        String(c.slug || '') === newColVal ||
        String(c.id || '') === newColVal,
    );
    const slug = colObj?.slug || activeTenantSlug;
    if (slug) {
      await loadCoursesForCollege(slug);
    }
  };

  const handleCourseSelect = async (newCourseVal: string) => {
    setTargetCourse(newCourseVal);
    await loadBranchesForCourse(currentSlug, newCourseVal);
  };

  const handleBranchSelect = async (newBranchVal: string) => {
    setTargetBranch(newBranchVal);
    await loadBatchesForCourseBranch(currentSlug, targetCourse, newBranchVal);
  };

  const effectiveCollegeCode = targetCollege || selectedCollegeObj?.colg_cd || selectedCollegeObj?.code || currentSlug;
  const effectiveCourseCode = targetCourse || '1';
  const effectiveBranchCode = targetBranch || '1';
  const effectiveBatchCode = targetBatch || '';

  const isMedicalCourse = useMemo(() => {
    const label = `${selectedCourseObj?.name || ''} ${selectedCourseObj?.academic_system || ''}`.toUpperCase();
    return label.includes('MBBS') || label.includes('MD') || label.includes('MS') || label.includes('PHASE');
  }, [selectedCourseObj]);

  // Live grid rows: keep uploaded rows synced with cascading cohort details when inherited or override enabled
  const gridRows: Array<StudentImportGridRow & { isTemplateSample?: boolean }> = useMemo(() => {
    if (parsedRows.length > 0) {
      return parsedRows.map((row, idx) => ({
        ...row,
        sNo: row.sNo || idx + 1,
        collegeCode: overrideSheetCohortWithCascade || !row.hasExplicitCollege ? effectiveCollegeCode : row.collegeCode,
        courseCode: overrideSheetCohortWithCascade || !row.hasExplicitCourse ? effectiveCourseCode : row.courseCode,
        branchCode: overrideSheetCohortWithCascade || !row.hasExplicitBranch ? effectiveBranchCode : row.branchCode,
        batchCode: overrideSheetCohortWithCascade || !row.hasExplicitBatch ? (effectiveBatchCode || row.batchCode) : row.batchCode,
      }));
    }

    const sampleMode = isMedicalCourse ? 'Phase' : 'Semester';
    const yearTag = selectedBatchObj?.year || String(new Date().getFullYear());
    return [
      {
        rowNum: 1,
        sNo: 1,
        collegeCode: effectiveCollegeCode,
        courseCode: effectiveCourseCode,
        branchCode: effectiveBranchCode,
        batchCode: effectiveBatchCode || yearTag,
        registrationNo: `${yearTag}100001`,
        rollNo: '',
        firstName: 'Aarav',
        middleName: 'Kumar',
        lastName: 'Sharma',
        name: 'Aarav Kumar Sharma',
        mobileNumber: '9876543210',
        emailAddress: `aarav.sharma@${currentSlug}.mederp.app`,
        residencyCode: 'D',
        residencyType: 'Day Scholar',
        mode: sampleMode,
        professionalPhase: isMedicalCourse ? '1st Professional MBBS (Phase I)' : 'Semester 1 (1st Year)',
        isValid: true,
        isTemplateSample: true,
      },
      {
        rowNum: 2,
        sNo: 2,
        collegeCode: effectiveCollegeCode,
        courseCode: effectiveCourseCode,
        branchCode: effectiveBranchCode,
        batchCode: effectiveBatchCode || yearTag,
        registrationNo: `${yearTag}100002`,
        rollNo: '',
        firstName: 'Ananya',
        middleName: '',
        lastName: 'Verma',
        name: 'Ananya Verma',
        mobileNumber: '9876543211',
        emailAddress: `ananya.verma@${currentSlug}.mederp.app`,
        residencyCode: 'H',
        residencyType: 'Hosteller',
        mode: sampleMode,
        professionalPhase: isMedicalCourse ? '1st Professional MBBS (Phase I)' : 'Semester 1 (1st Year)',
        isValid: true,
        isTemplateSample: true,
      },
    ];
  }, [
    parsedRows,
    overrideSheetCohortWithCascade,
    effectiveCollegeCode,
    effectiveCourseCode,
    effectiveBranchCode,
    effectiveBatchCode,
    isMedicalCourse,
    selectedBatchObj,
    currentSlug,
  ]);

  // Download genuine .xlsx template cleanly (no CSV fallback)
  const handleDownloadExcel = async () => {
    setDownloadingExcel(true);
    setFeedback(null);
    try {
      const qp = new URLSearchParams({
        tenant: currentSlug,
        collegeCode: effectiveCollegeCode,
        collegeName: selectedCollegeObj?.name || currentSlug,
        courseCode: effectiveCourseCode,
        courseName: selectedCourseObj?.name || '',
        branchCode: effectiveBranchCode,
        branchName: selectedBranchObj?.name || '',
        batchCode: effectiveBatchCode,
        batchName: selectedBatchObj?.name || '',
      });
      const res = await fetch(`${apiBase}/student-master/import-template?${qp.toString()}`, {
        headers: getHeaders(currentSlug),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.message || `Failed to generate Excel template (HTTP ${res.status})`);
      }

      const blob = await res.blob();
      const disp = res.headers.get('content-disposition') || '';
      const fnMatch = disp.match(/filename="?([^"]+)"?/i);
      const downloadName = fnMatch?.[1] || `STUDENT_IMPORT_${effectiveCourseCode}_${effectiveBranchCode}.xlsx`;

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = downloadName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      setFeedback({
        type: 'success',
        text: `Excel (.xlsx) downloaded for ${selectedCourseObj?.name || effectiveCourseCode} (${effectiveBranchCode} • Batch ${effectiveBatchCode || 'Active'}). Fill rows & upload below.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to download Excel file.' });
    } finally {
      setDownloadingExcel(false);
    }
  };

  // Parse uploaded .xlsx / .xls / .csv natively via backend Excel parser
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setImportResult(null);
    setFeedback(null);
    setParsingFile(true);

    try {
      const base64: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read selected file.'));
        reader.readAsDataURL(file);
      });

      const res = await fetch(`${apiBase}/student-master/excel-preview?tenant=${encodeURIComponent(currentSlug)}`, {
        method: 'POST',
        headers: getHeaders(currentSlug, true),
        body: JSON.stringify({
          fileBase64: base64,
          fileName: file.name,
          collegeCode: effectiveCollegeCode,
          courseCode: effectiveCourseCode,
          branchCode: effectiveBranchCode,
          batchCode: effectiveBatchCode,
        }),
      });
      const json = await res.json().catch(() => ({}));
      const data = json.data !== undefined ? json.data : json;
      if (!res.ok) {
        throw new Error(json.message || 'Failed to parse uploaded spreadsheet.');
      }

      const rows: StudentImportGridRow[] = Array.isArray(data.rows) ? data.rows : [];
      if (rows.length === 0) {
        setParsedRows([]);
        setFeedback({ type: 'error', text: 'No valid student rows were found in the uploaded file.' });
        return;
      }
      setParsedRows(rows);
      setFeedback({
        type: 'info',
        text: `Parsed ${rows.length} student row(s) (${data.validCount ?? rows.length} ready). Review the grid below and click Import & Save.`,
      });
    } catch (err: any) {
      setParsedRows([]);
      setFeedback({ type: 'error', text: err?.message || 'Could not parse uploaded Excel/CSV file.' });
    } finally {
      setParsingFile(false);
      e.target.value = '';
    }
  };

  const handleExecuteImport = async () => {
    if (parsedRows.length === 0) {
      setFeedback({ type: 'error', text: 'Please upload a filled Excel (.xlsx/.xls) or CSV file first.' });
      return;
    }

    const readyRows = gridRows.filter((r) => r.isValid);
    if (readyRows.length === 0) {
      setFeedback({ type: 'error', text: 'No valid student rows to import. Please fix highlighted rows in Excel and re-upload.' });
      return;
    }

    setImportingBulk(true);
    setImportResult(null);
    setFeedback(null);

    try {
      const payload = {
        students: readyRows.map((r) => ({
          collegeId: r.collegeCode || effectiveCollegeCode,
          collegeCode: r.collegeCode || effectiveCollegeCode,
          collegeName: selectedCollegeObj?.name || currentSlug.toUpperCase(),
          courseId: r.courseCode || effectiveCourseCode,
          courseCode: r.courseCode || effectiveCourseCode,
          branchId: r.branchCode || effectiveBranchCode,
          branchCode: r.branchCode || effectiveBranchCode,
          batchId: r.batchCode || effectiveBatchCode,
          batchCode: r.batchCode || effectiveBatchCode,
          registrationNo: r.registrationNo || undefined,
          rollNo: r.rollNo || undefined,
          firstName: r.firstName,
          middleName: r.middleName || undefined,
          lastName: r.lastName || '',
          name: r.name,
          mobileNumber: r.mobileNumber || undefined,
          emailAddress: r.emailAddress || undefined,
          residencyType: r.residencyType,
          residencyCode: r.residencyCode,
          mode: r.mode,
          professionalPhase: r.professionalPhase,
        })),
      };

      const res = await fetch(`${apiBase}/student-master/bulk?tenant=${encodeURIComponent(currentSlug)}`, {
        method: 'POST',
        headers: getHeaders(currentSlug, true),
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      const data = json.data !== undefined ? json.data : json;
      if (!res.ok) {
        throw new Error(json.message || 'Bulk import request failed.');
      }

      setImportResult({
        success: Number(data.failedCount || 0) === 0,
        total: Number(data.total || readyRows.length),
        createdCount: Number(data.createdCount || data.created?.length || 0),
        updatedCount: Number(data.updatedCount || 0),
        failedCount: Number(data.failedCount || data.failed?.length || 0),
        failed: Array.isArray(data.failed) ? data.failed : [],
      });
      onImportSuccess();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network/server error during bulk import.' });
    } finally {
      setImportingBulk(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-sm">
      <div className="bg-white dark:bg-[#1E293B] border border-[#E7EAF3] dark:border-slate-700/80 rounded-[22px] shadow-2xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden">
        {/* Header (Theme.md deep purple banner) */}
        <div className="px-6 py-4 bg-[#2D2575] text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-lg font-bold">
              📊
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black tracking-tight">
                Bulk Import Students — Dynamic Excel (.xlsx)
              </h3>
              <p className="text-[11px] text-white/80 font-medium">
                Select College → Course → Branch → Batch, download formatted Excel, review live grid & save to PostgreSQL
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition cursor-pointer"
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1 text-xs bg-[#F6F8FC] dark:bg-slate-900/40">
          {/* 1. CASCADING COHORT SELECTION */}
          <div className="p-4 sm:p-5 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-black uppercase tracking-wider text-[#1B1E28] dark:text-white flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-[#F36C21]/15 text-[#F36C21] text-[10px]">Step 1</span>
                  <span>Target College → Course → Branch → Batch (Cascading)</span>
                </h4>
                <p className="text-[11px] text-[#4E5969] dark:text-slate-400 mt-0.5">
                  Download styled <span className="font-bold text-[#00C48C]">.xlsx Excel</span> for the selected cohort or override blank rows automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadExcel}
                disabled={downloadingExcel || !effectiveCourseCode}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#00C48C] hover:bg-emerald-600 text-white font-extrabold text-xs shadow-sm transition cursor-pointer disabled:opacity-50 shrink-0"
              >
                <span>{downloadingExcel ? '⏳ Generating Excel...' : '⬇ Download Excel (.xlsx)'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* College */}
              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-[#4E5969] dark:text-slate-400 uppercase tracking-wider">
                  1. College (CollegeCode) *
                </label>
                <select
                  value={targetCollege}
                  onChange={(e) => handleCollegeSelect(e.target.value)}
                  className="w-full h-9 px-3 text-xs font-bold rounded-xl bg-[#F6F8FC] dark:bg-slate-800 border border-[#E7EAF3] dark:border-slate-700 text-[#1B1E28] dark:text-white focus:outline-none focus:border-[#5B4BFF] cursor-pointer"
                >
                  {colleges.length > 0 ? (
                    colleges.map((col) => {
                      const val = String(col.colg_cd || col.code || col.slug || col.id);
                      return (
                        <option key={col.id || col.slug || val} value={val}>
                          {`[#${val}] ${col.name}`}
                        </option>
                      );
                    })
                  ) : (
                    <option value={effectiveCollegeCode}>[#{effectiveCollegeCode}] Active Tenant</option>
                  )}
                </select>
              </div>

              {/* Course */}
              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-[#4E5969] dark:text-slate-400 uppercase tracking-wider">
                  2. Course (CourseCode) *
                </label>
                <select
                  value={targetCourse}
                  onChange={(e) => handleCourseSelect(e.target.value)}
                  disabled={loadingCourses || coursesList.length === 0}
                  className="w-full h-9 px-3 text-xs font-bold rounded-xl bg-[#F6F8FC] dark:bg-slate-800 border border-[#E7EAF3] dark:border-slate-700 text-[#1B1E28] dark:text-white focus:outline-none focus:border-[#5B4BFF] disabled:opacity-50 cursor-pointer"
                >
                  {loadingCourses ? (
                    <option value="">Loading courses...</option>
                  ) : coursesList.length > 0 ? (
                    coursesList.map((crs) => (
                      <option key={crs.id || crs.course_cd} value={crs.course_cd}>
                        {`[#${crs.course_cd}] ${crs.name}`}
                      </option>
                    ))
                  ) : (
                    <option value="">No active courses</option>
                  )}
                </select>
              </div>

              {/* Branch */}
              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-[#4E5969] dark:text-slate-400 uppercase tracking-wider">
                  3. Branch (BranchCode) *
                </label>
                <select
                  value={targetBranch}
                  onChange={(e) => handleBranchSelect(e.target.value)}
                  disabled={loadingBranches || branchesList.length === 0}
                  className="w-full h-9 px-3 text-xs font-bold rounded-xl bg-[#F6F8FC] dark:bg-slate-800 border border-[#E7EAF3] dark:border-slate-700 text-[#1B1E28] dark:text-white focus:outline-none focus:border-[#5B4BFF] disabled:opacity-50 cursor-pointer"
                >
                  {loadingBranches ? (
                    <option value="">Loading branches...</option>
                  ) : branchesList.length > 0 ? (
                    branchesList.map((br) => (
                      <option key={`${br.id}_${br.branch_cd}`} value={br.branch_cd}>
                        {`[#${br.branch_cd}] ${br.name}`}
                      </option>
                    ))
                  ) : (
                    <option value="1">[#1] Core Branch</option>
                  )}
                </select>
              </div>

              {/* Batch */}
              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-[#4E5969] dark:text-slate-400 uppercase tracking-wider">
                  4. Batch (BatchCode) *
                </label>
                <select
                  value={targetBatch}
                  onChange={(e) => setTargetBatch(e.target.value)}
                  disabled={loadingBatches}
                  className="w-full h-9 px-3 text-xs font-bold rounded-xl bg-[#F6F8FC] dark:bg-slate-800 border border-[#E7EAF3] dark:border-slate-700 text-[#1B1E28] dark:text-white focus:outline-none focus:border-[#5B4BFF] disabled:opacity-50 cursor-pointer"
                >
                  {loadingBatches ? (
                    <option value="">Loading batches...</option>
                  ) : batchesList.length > 0 ? (
                    batchesList.map((bat) => (
                      <option key={`${bat.id}_${bat.batch_cd}`} value={bat.batch_cd}>
                        {`[#${bat.batch_cd}] ${bat.name}`}
                      </option>
                    ))
                  ) : (
                    <option value={String(new Date().getFullYear())}>
                      {`[#${new Date().getFullYear()}] ${new Date().getFullYear()} Batch`}
                    </option>
                  )}
                </select>
              </div>
            </div>

            {/* Active Cascading Code Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E7EAF3] dark:border-slate-800 text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-[#4E5969] dark:text-slate-400">Active Cascading Codes:</span>
                <span className="px-2 py-0.5 rounded-lg bg-[#F36C21]/10 text-[#F36C21] font-mono font-bold">
                  CollegeCode: {effectiveCollegeCode || '—'}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-[#5B4BFF]/10 text-[#5B4BFF] font-mono font-bold">
                  CourseCode: {effectiveCourseCode || '—'}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-teal-500/10 text-teal-700 dark:text-teal-300 font-mono font-bold">
                  BranchCode: {effectiveBranchCode || '—'}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-sky-500/10 text-sky-700 dark:text-sky-300 font-mono font-bold">
                  BatchCode: {effectiveBatchCode || '—'}
                </span>
              </div>
              {parsedRows.length > 0 && (
                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#1B1E28] dark:text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={overrideSheetCohortWithCascade}
                    onChange={(e) => setOverrideSheetCohortWithCascade(e.target.checked)}
                    className="rounded border-slate-300 text-[#5B4BFF] focus:ring-[#5B4BFF]"
                  />
                  <span>Force override sheet cohort codes with active cascading</span>
                </label>
              )}
            </div>
          </div>

          {/* 2. EXCEL UPLOAD DROPZONE */}
          <div className="p-4 sm:p-5 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-black uppercase tracking-wider text-[#1B1E28] dark:text-white flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full bg-[#5B4BFF]/15 text-[#5B4BFF] text-[10px]">Step 2</span>
                <span>Upload Filled Excel File (.xlsx / .xls / .csv)</span>
              </label>
              {fileName && (
                <button
                  type="button"
                  onClick={() => {
                    setFileName('');
                    setParsedRows([]);
                    setImportResult(null);
                    setFeedback(null);
                  }}
                  className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                >
                  Clear Uploaded File
                </button>
              )}
            </div>

            <div className="relative border-2 border-dashed border-[#E7EAF3] dark:border-slate-700 hover:border-[#5B4BFF] dark:hover:border-[#5B4BFF] rounded-2xl p-5 text-center transition bg-[#F6F8FC] dark:bg-slate-950/40">
              <input
                type="file"
                accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                onChange={handleFileChange}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
              <div className="pointer-events-none space-y-1.5">
                <div className="text-2xl">{parsingFile ? '⏳' : '📁'}</div>
                {fileName ? (
                  <p className="font-extrabold text-[#5B4BFF] text-sm">
                    {parsingFile ? `Parsing ${fileName}...` : `Loaded: ${fileName} (${parsedRows.length} rows)`}
                  </p>
                ) : (
                  <>
                    <p className="font-bold text-[#1B1E28] dark:text-slate-200">
                      Click to browse or drag &amp; drop your filled Excel (.xlsx / .xls) file
                    </p>
                    <p className="text-[11px] text-[#4E5969] dark:text-slate-400">
                      Headers: S.No, CollegeCode, CourseCode, BranchCode, BatchCode, Registration No, Roll No (Optional), First Name, Middle Name, Last Name, Mobile No, Email Id, Residency (H/D), Mode (Semester/Phase)
                    </p>
                  </>
                )}
              </div>
            </div>

            {feedback && (
              <div
                className={`px-3.5 py-2.5 rounded-xl text-xs font-bold border ${
                  feedback.type === 'success'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                    : feedback.type === 'error'
                    ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                    : 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800'
                }`}
              >
                {feedback.text}
              </div>
            )}
          </div>

          {/* 3. ALWAYS-VISIBLE LIVE GRID */}
          <div className="p-4 sm:p-5 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-[#1B1E28] dark:text-white flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-[#2D2575] text-white text-[10px]">Step 3</span>
                  <span>
                    {parsedRows.length > 0
                      ? `Uploaded Student Verification Grid (${gridRows.length} Rows)`
                      : 'Live Course Template Grid (Auto-synced from Cascading)'}
                  </span>
                </h4>
                {parsedRows.length > 0 ? (
                  <>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-bold text-[10px]">
                      ✓ {gridRows.filter((r) => r.isValid).length} Valid
                    </span>
                    {gridRows.some((r) => !r.isValid) && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 font-bold text-[10px]">
                        ✕ {gridRows.filter((r) => !r.isValid).length} Invalid
                      </span>
                    )}
                  </>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-bold text-[10px]">
                    Template Preview
                  </span>
                )}
              </div>
              <span className="text-[11px] font-medium text-[#4E5969] dark:text-slate-400">
                Course: <strong className="text-[#1B1E28] dark:text-white">{selectedCourseObj?.name || effectiveCourseCode}</strong>
              </span>
            </div>

            <div className="border border-[#E7EAF3] dark:border-slate-800 rounded-xl overflow-x-auto max-h-72 overflow-y-auto">
              <table className="w-full text-left text-[11px] border-collapse">
                <thead className="sticky top-0 z-10 text-white uppercase text-[9.5px] font-extrabold tracking-wider">
                  <tr className="bg-[#2D2575]">
                    <th className="py-2.5 px-2.5 border-r border-white/10 text-center">S.No</th>
                    <th className="py-2.5 px-2.5 border-r border-white/10 bg-[#F36C21] text-center whitespace-nowrap">CollegeCode</th>
                    <th className="py-2.5 px-2.5 border-r border-white/10 bg-[#F36C21] text-center whitespace-nowrap">CourseCode</th>
                    <th className="py-2.5 px-2.5 border-r border-white/10 bg-[#F36C21] text-center whitespace-nowrap">BranchCode</th>
                    <th className="py-2.5 px-2.5 border-r border-white/10 bg-[#F36C21] text-center whitespace-nowrap">BatchCode</th>
                    <th className="py-2.5 px-2.5 border-r border-white/10 bg-[#5B4BFF] whitespace-nowrap">Registration No</th>
                    <th className="py-2.5 px-2.5 border-r border-white/10 bg-[#5B4BFF] whitespace-nowrap">Roll No (Optional)</th>
                    <th className="py-2.5 px-2.5 border-r border-white/10 bg-teal-600 whitespace-nowrap">First Name</th>
                    <th className="py-2.5 px-2.5 border-r border-white/10 bg-teal-600 whitespace-nowrap">Middle Name</th>
                    <th className="py-2.5 px-2.5 border-r border-white/10 bg-teal-600 whitespace-nowrap">Last Name</th>
                    <th className="py-2.5 px-2.5 border-r border-white/10 bg-sky-600 whitespace-nowrap">Mobile No</th>
                    <th className="py-2.5 px-2.5 border-r border-white/10 bg-sky-600 whitespace-nowrap">Email Id</th>
                    <th className="py-2.5 px-2.5 border-r border-white/10 bg-violet-600 text-center whitespace-nowrap">Residency (H/D)</th>
                    <th className="py-2.5 px-2.5 border-r border-white/10 bg-violet-600 text-center whitespace-nowrap">Mode (Semester/Phase)</th>
                    <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7EAF3] dark:divide-slate-800 bg-white dark:bg-slate-900">
                  {gridRows.map((r, i) => (
                    <tr
                      key={`${r.sNo}-${r.registrationNo}-${i}`}
                      className={
                        r.isTemplateSample
                          ? 'bg-slate-50/70 dark:bg-slate-800/30 text-slate-600 dark:text-slate-300'
                          : 'hover:bg-[#F6F8FC] dark:hover:bg-slate-800/50 text-[#1B1E28] dark:text-slate-100'
                      }
                    >
                      <td className="py-2 px-2.5 text-center font-mono font-bold text-slate-500">{r.sNo}</td>
                      <td className="py-2 px-2.5 text-center font-mono font-bold text-[#F36C21]">{r.collegeCode}</td>
                      <td className="py-2 px-2.5 text-center font-mono font-bold text-[#5B4BFF]">{r.courseCode}</td>
                      <td className="py-2 px-2.5 text-center font-mono font-bold text-teal-600 dark:text-teal-400">{r.branchCode}</td>
                      <td className="py-2 px-2.5 text-center font-mono font-bold text-sky-600 dark:text-sky-400">{r.batchCode}</td>
                      <td className="py-2 px-2.5 font-mono font-bold whitespace-nowrap">
                        {r.registrationNo || <span className="text-[#5B4BFF]">[Auto]</span>}
                      </td>
                      <td className="py-2 px-2.5 font-mono text-slate-500 whitespace-nowrap">{r.rollNo || '—'}</td>
                      <td className="py-2 px-2.5 font-bold whitespace-nowrap">{r.firstName || '—'}</td>
                      <td className="py-2 px-2.5 whitespace-nowrap">{r.middleName || '—'}</td>
                      <td className="py-2 px-2.5 font-bold whitespace-nowrap">{r.lastName || '—'}</td>
                      <td className="py-2 px-2.5 font-mono whitespace-nowrap">{r.mobileNumber || '—'}</td>
                      <td className="py-2 px-2.5 font-mono text-[10.5px] whitespace-nowrap">{r.emailAddress || '—'}</td>
                      <td className="py-2 px-2.5 text-center whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            r.residencyCode === 'H'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                              : 'bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300'
                          }`}
                        >
                          {r.residencyCode} ({r.residencyType})
                        </span>
                      </td>
                      <td className="py-2 px-2.5 text-center whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300 text-[10px] font-bold">
                          {r.mode}
                        </span>
                      </td>
                      <td className="py-2 px-2.5 text-center whitespace-nowrap">
                        {r.isTemplateSample ? (
                          <span className="text-[10px] font-bold text-slate-400">Sample</span>
                        ) : r.isValid ? (
                          <span className="text-[10px] font-bold text-emerald-600">🟢 Ready</span>
                        ) : (
                          <span className="text-[10px] font-bold text-rose-600" title={r.validationError}>
                            🔴 {r.validationError || 'Invalid'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 4. IMPORT RESULTS SUMMARY */}
          {importResult && (
            <div
              className={`p-4 rounded-[22px] border space-y-3 ${
                importResult.failedCount === 0
                  ? 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-800'
                  : 'bg-amber-50 border-amber-200 dark:bg-amber-950/30 dark:border-amber-800'
              }`}
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-black text-[#1B1E28] dark:text-white flex items-center gap-2">
                  <span>{importResult.failedCount === 0 ? '🎉' : '⚠️'}</span>
                  <span>Import Completed — Edit any student one-by-one or update profile photo directly from Directory</span>
                </h4>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800">
                  <span className="block text-[9px] text-slate-400 uppercase font-black">Processed</span>
                  <span className="font-black text-sm text-[#1B1E28] dark:text-white">{importResult.total}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800">
                  <span className="block text-[9px] text-emerald-600 uppercase font-black">Created</span>
                  <span className="font-black text-sm text-emerald-600">{importResult.createdCount}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800">
                  <span className="block text-[9px] text-[#5B4BFF] uppercase font-black">Updated</span>
                  <span className="font-black text-sm text-[#5B4BFF]">{importResult.updatedCount}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800">
                  <span className="block text-[9px] text-rose-500 uppercase font-black">Failed</span>
                  <span className="font-black text-sm text-rose-500">{importResult.failedCount}</span>
                </div>
              </div>
              {importResult.failed.length > 0 && (
                <div className="max-h-28 overflow-y-auto rounded-xl bg-white/80 dark:bg-slate-900/70 p-2.5 text-[11px] text-rose-700 dark:text-rose-300 space-y-1">
                  {importResult.failed.map((f, idx) => (
                    <div key={idx}>
                      Row {f.row} ({f.registrationNo || f.name}): {f.error}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-white dark:bg-[#1E293B] border-t border-[#E7EAF3] dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-[11px] text-[#4E5969] dark:text-slate-400 font-medium">
            💡 After import, click Edit on any student to update individual details or upload a Profile Picture in 1 click.
          </span>
          <div className="flex items-center gap-3 self-end sm:self-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-bold text-[#4E5969] dark:text-slate-300 bg-[#F6F8FC] dark:bg-slate-800 border border-[#E7EAF3] dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleExecuteImport}
              disabled={importingBulk || parsedRows.length === 0}
              className="px-6 py-2.5 rounded-xl bg-[#5B4BFF] hover:bg-indigo-700 text-white font-extrabold text-xs shadow-sm transition flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {importingBulk ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin inline-block" />
                  <span>Importing to PostgreSQL...</span>
                </>
              ) : (
                <span>
                  🚀 Import &amp; Save {parsedRows.length > 0 ? `${gridRows.filter((r) => r.isValid).length} Students` : 'Students'}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
