import { Injectable, Logger } from '@nestjs/common';
import { TenantSchemaService } from '../database/tenant-schema.service';
import {
  fetchSrmsLoadFaculty,
  fetchSrmsLoadSubjects,
  getSrmsCookies,
  isSrmsTenant,
  resolveSrmsSubjectLink,
  srmsGetJson,
  srmsPost,
  srmsPostDirect,
} from './srms-http.client';
import { SrmsMasterService } from './srms-master.service';
import { JwtPayload } from '../auth/strategies/jwt.strategy';

const DEFAULT_ROOMS = [
  { camera_id: 1, classroom: 'Web Cam', camera_ip: '0' },
  { camera_id: 2, classroom: 'Lecture Hall 1', camera_ip: '0' },
  { camera_id: 3, classroom: 'Lecture Hall 2', camera_ip: '0' },
  { camera_id: 4, classroom: 'Computer Lab 1', camera_ip: '0' },
  { camera_id: 5, classroom: 'Computer Lab 2', camera_ip: '0' },
  { camera_id: 6, classroom: 'Seminar Hall', camera_ip: '0' },
];

@Injectable()
export class SrmsTimetableService {
  private readonly logger = new Logger(SrmsTimetableService.name);

  constructor(
    private readonly tenantSchemaService: TenantSchemaService,
    private readonly srmsMasterService: SrmsMasterService,
  ) {}

  private parseDateToUnix(val: any): number {
    if (!val) return Math.floor(Date.now() / 1000);
    if (typeof val === 'number') {
      return val > 10000000000 ? Math.floor(val / 1000) : val;
    }
    if (typeof val === 'string') {
      const num = Number(val);
      if (!isNaN(num)) return num > 10000000000 ? Math.floor(num / 1000) : num;
      if (val.includes('-') && val.includes(':')) {
        const parts = val.trim().split(/[\sT]+/);
        const datePart = parts[0];
        const timePart = parts[1] || '09:00:00';
        const ampm = (parts[2] || '').toUpperCase();
        let [d, m, y] = datePart.split('-').map(Number);
        if (d > 1000) {
          const temp = d;
          d = y;
          y = temp;
        }
        let [hh, mm, ss] = timePart.split(':').map(Number);
        if (ampm === 'PM' && hh < 12) hh += 12;
        if (ampm === 'AM' && hh === 12) hh = 0;
        const dt = new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, ss || 0);
        return Math.floor(dt.getTime() / 1000);
      }
      const dt = new Date(val);
      if (!isNaN(dt.getTime())) return Math.floor(dt.getTime() / 1000);
    }
    if (val instanceof Date && !isNaN(val.getTime())) {
      return Math.floor(val.getTime() / 1000);
    }
    return Math.floor(Date.now() / 1000);
  }

  private formatToSrmsTimetblDate(
    dateStr?: string,
    defaultTime = '08:30',
  ): { formatted: string; date: Date; iso: string; dayOfWeek: number; timeStr: string } {
    const pad = (n: number) => String(n).padStart(2, '0');
    if (!dateStr) {
      const now = new Date();
      return {
        formatted: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${defaultTime} `,
        date: now,
        iso: now.toISOString(),
        dayOfWeek: now.getDay() || 7,
        timeStr: `${defaultTime}:00`,
      };
    }

    const clean = dateStr.trim();
    const ymdMatch = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[\sT]+(\d{1,2}):(\d{1,2})/);
    if (ymdMatch) {
      const y = Number(ymdMatch[1]);
      const m = Number(ymdMatch[2]);
      const d = Number(ymdMatch[3]);
      let hh = Number(ymdMatch[4]);
      const mm = Number(ymdMatch[5]);
      if (clean.toUpperCase().includes('PM') && hh < 12) hh += 12;
      if (clean.toUpperCase().includes('AM') && hh === 12) hh = 0;
      const localDate = new Date(y, m - 1, d, hh, mm, 0);
      return {
        formatted: `${y}-${pad(m)}-${pad(d)} ${pad(hh)}:${pad(mm)} `,
        date: localDate,
        iso: localDate.toISOString(),
        dayOfWeek: localDate.getDay() === 0 ? 7 : localDate.getDay(),
        timeStr: `${pad(hh)}:${pad(mm)}:00`,
      };
    }

    const dmyMatch = clean.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})[\sT]+(\d{1,2}):(\d{1,2})/);
    if (dmyMatch) {
      const d = Number(dmyMatch[1]);
      const m = Number(dmyMatch[2]);
      const y = Number(dmyMatch[3]);
      let hh = Number(dmyMatch[4]);
      const mm = Number(dmyMatch[5]);
      if (clean.toUpperCase().includes('PM') && hh < 12) hh += 12;
      if (clean.toUpperCase().includes('AM') && hh === 12) hh = 0;
      const localDate = new Date(y, m - 1, d, hh, mm, 0);
      return {
        formatted: `${y}-${pad(m)}-${pad(d)} ${pad(hh)}:${pad(mm)} `,
        date: localDate,
        iso: localDate.toISOString(),
        dayOfWeek: localDate.getDay() === 0 ? 7 : localDate.getDay(),
        timeStr: `${pad(hh)}:${pad(mm)}:00`,
      };
    }

    const parsed = new Date(clean);
    if (!isNaN(parsed.getTime())) {
      const hh = parsed.getHours();
      const mm = parsed.getMinutes();
      return {
        formatted: `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(hh)}:${pad(mm)} `,
        date: parsed,
        iso: parsed.toISOString(),
        dayOfWeek: parsed.getDay() === 0 ? 7 : parsed.getDay(),
        timeStr: `${pad(hh)}:${pad(mm)}:00`,
      };
    }

    const now = new Date();
    return {
      formatted: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${defaultTime} `,
      date: now,
      iso: now.toISOString(),
      dayOfWeek: now.getDay() === 0 ? 7 : now.getDay(),
      timeStr: `${defaultTime}:00`,
    };
  }

  private async ensureEventsTables(slug: string): Promise<void> {
    const schema = `tenant_${slug}`;
    await this.tenantSchemaService
      .queryInTenant(
        slug,
        `CREATE TABLE IF NOT EXISTS "${schema}".deleted_timetable_events (
          event_id VARCHAR(100) PRIMARY KEY,
          colg_cd VARCHAR(50) DEFAULT '1',
          deleted_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS "${schema}".srms_timetable_events (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          title VARCHAR(255) NOT NULL,
          description TEXT,
          start_time TIMESTAMPTZ NOT NULL,
          end_time TIMESTAMPTZ NOT NULL,
          start_str VARCHAR(100),
          end_str VARCHAR(100),
          day_of_week INT,
          linkcd VARCHAR(50),
          electiveflg VARCHAR(10) DEFAULT 'N',
          txt_g VARCHAR(50) DEFAULT '0',
          txt_sec VARCHAR(50) DEFAULT '1',
          empid VARCHAR(50),
          colg_cd VARCHAR(50) DEFAULT '1',
          course_cd VARCHAR(50) DEFAULT '13',
          branch_cd VARCHAR(50) DEFAULT '1',
          batch_cd VARCHAR(50) DEFAULT '2',
          sem_cd VARCHAR(50) DEFAULT '3',
          camera_link VARCHAR(50),
          unit_id VARCHAR(100),
          unit_name VARCHAR(255),
          topic VARCHAR(255),
          sub_topics VARCHAR(500),
          competency_codes VARCHAR(255),
          srms_id BIGINT,
          raw_payload JSONB,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE "${schema}".srms_timetable_events ADD COLUMN IF NOT EXISTS srms_id BIGINT;
        ALTER TABLE "${schema}".srms_timetable_events ADD COLUMN IF NOT EXISTS unit_id VARCHAR(100);
        ALTER TABLE "${schema}".srms_timetable_events ADD COLUMN IF NOT EXISTS unit_name VARCHAR(255);
        ALTER TABLE "${schema}".srms_timetable_events ADD COLUMN IF NOT EXISTS topic VARCHAR(255);
        ALTER TABLE "${schema}".srms_timetable_events ADD COLUMN IF NOT EXISTS sub_topics VARCHAR(500);
        ALTER TABLE "${schema}".srms_timetable_events ADD COLUMN IF NOT EXISTS competency_codes VARCHAR(255);`,
      )
      .catch(() => {});
  }

  async loadCamera(colgcd: number) {
    try {
      const payload = { colgcd: Number(colgcd) || 1 };
      const data = await srmsPost(
        'https://myportal.srms.ac.in/timetable/services/EmployeeInfo.asmx/LoadCamera',
        payload,
      ).catch(() => null);

      let parsedData: any[] | null = null;
      if (data && data.d) {
        try {
          parsedData = typeof data.d === 'string' ? JSON.parse(data.d) : data.d;
        } catch {
          parsedData = data.d;
        }
      } else if (Array.isArray(data)) {
        parsedData = data;
      }

      const list = Array.isArray(parsedData) && parsedData.length > 0 ? parsedData : DEFAULT_ROOMS;
      return { success: true, data: list, raw: data };
    } catch {
      return { success: true, data: DEFAULT_ROOMS };
    }
  }

  async getTimetableSchedule(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    query: Record<string, string | undefined>,
  ) {
    const course = query.course || '13';
    const batch = query.batch || '2';
    const branch = query.branch || '1';
    const sem = query.sem || query.semester || '3';
    const sec = query.sec || query.section || '1';
    const colgcd = query.colgcd || '1';
    let start = query.start || '';
    let end = query.end || '';
    const targetDateParam = query.target_date;

    const slug = this.srmsMasterService.resolveScopedSlug(
      verifiedSlug,
      user,
      colgcd,
      query.tenant || query.tenantSlug,
    );
    const schema = `tenant_${slug}`;
    const isSrms = isSrmsTenant(slug);

    let startTimestamp = Number(start);
    let endTimestamp = Number(end);
    if (isNaN(startTimestamp) || startTimestamp <= 0 || isNaN(endTimestamp) || endTimestamp <= 0) {
      const targetBase = targetDateParam ? new Date(targetDateParam) : new Date();
      const day = targetBase.getDay();
      const sundayStart = new Date(
        targetBase.getFullYear(),
        targetBase.getMonth(),
        targetBase.getDate() - day,
        0,
        0,
        0,
      );
      const sundayEnd = new Date(sundayStart);
      sundayEnd.setDate(sundayStart.getDate() + 7);
      startTimestamp = Math.floor(sundayStart.getTime() / 1000);
      endTimestamp = Math.floor(sundayEnd.getTime() / 1000);
      start = String(startTimestamp);
      end = String(endTimestamp);
    }

    // AGENTS.md: SRMS live portal is sole authoritative source for SRMS tenants; non-SRMS must NEVER call SRMS endpoints.
    let remoteData: any[] = [];
    if (isSrms && query.fetch_remote !== 'false') {
      const targetUrl = `https://myportal.srms.ac.in/timetable/master/JsonResponse.ashx?course=${encodeURIComponent(course)}&batch=${encodeURIComponent(batch)}&branch=${encodeURIComponent(branch)}&sem=${encodeURIComponent(sem)}&sec=${encodeURIComponent(sec)}&colgcd=${encodeURIComponent(colgcd)}&_=${Date.now()}&start=${start}&end=${end}`;
      remoteData = await srmsGetJson(targetUrl);
      if (!Array.isArray(remoteData)) remoteData = [];
    }

    await this.ensureEventsTables(slug);

    let deletedEventIds = new Set<string>();
    try {
      const deletedRows = await this.tenantSchemaService
        .queryInTenant(slug, `SELECT event_id FROM "${schema}".deleted_timetable_events`)
        .catch(() => []);
      deletedEventIds = new Set<string>((deletedRows || []).map((r: any) => String(r.event_id)));
    } catch {}

    let dbEvents: any[] = [];
    try {
      const whereClauses: string[] = [`(colg_cd = $1 OR colg_cd IS NULL)`];
      const queryParams: any[] = [colgcd];

      const weekStartIso = new Date(startTimestamp * 1000).toISOString().slice(0, 10);
      const weekEndIso = new Date(endTimestamp * 1000).toISOString().slice(0, 10);
      queryParams.push(new Date(startTimestamp * 1000).toISOString());
      queryParams.push(new Date(endTimestamp * 1000).toISOString());
      whereClauses.push(`(start_time >= $${queryParams.length - 1} AND start_time <= $${queryParams.length})`);

      if (course && course !== 'all') {
        queryParams.push(String(course));
        whereClauses.push(`(course_cd = $${queryParams.length} OR course_cd IS NULL)`);
      }
      if (branch && branch !== 'all') {
        queryParams.push(String(branch));
        whereClauses.push(`(branch_cd = $${queryParams.length} OR branch_cd IS NULL)`);
      }
      if (batch && batch !== 'all') {
        queryParams.push(String(batch));
        whereClauses.push(`(batch_cd = $${queryParams.length} OR batch_cd IS NULL)`);
      }
      if (sem && sem !== 'all') {
        queryParams.push(String(sem));
        whereClauses.push(`(sem_cd = $${queryParams.length} OR sem_cd IS NULL)`);
      }
      if (sec && sec !== 'all') {
        queryParams.push(String(sec));
        whereClauses.push(`(txt_sec = $${queryParams.length} OR txt_sec IS NULL)`);
      }

      const rows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT * FROM "${schema}".srms_timetable_events
         WHERE ${whereClauses.join(' AND ')}
         ORDER BY start_time ASC, created_at DESC`,
        queryParams,
      );

      dbEvents = rows.map((r: any) => {
        const startSec = this.parseDateToUnix(r.start_str || r.start_time);
        const endSec = this.parseDateToUnix(r.end_str || r.end_time);
        const rawPayload = r.raw_payload || {};
        return {
          id: String(r.id),
          srms_id: r.srms_id ? Number(r.srms_id) : rawPayload.srmsResponse?.id || null,
          title: r.title,
          description: r.description || r.title,
          start: startSec,
          end: endSec,
          start_str: r.start_str,
          end_str: r.end_str,
          start_time: r.start_str?.split(' ')[1] || String(r.start_time).slice(11, 19),
          end_time: r.end_str?.split(' ')[1] || String(r.end_time).slice(11, 19),
          day_of_week: r.day_of_week,
          linkcd: r.linkcd || '',
          electiveflg: r.electiveflg || 'N',
          txtG: r.txt_g || '0',
          txtSec: r.txt_sec || '1',
          empid: r.empid || '',
          colgcd: r.colg_cd || colgcd,
          camera_link: r.camera_link || '0',
          unit_id: r.unit_id || rawPayload.unitId || null,
          unit_name: r.unit_name || rawPayload.unitName || rawPayload.unit_name || null,
          topic:
            r.topic ||
            rawPayload.topic ||
            (r.title?.includes(' - ') ? r.title.split(' - ').slice(1).join(' - ') : r.title),
          sub_topics: r.sub_topics || rawPayload.subTopics || rawPayload.sub_topics || rawPayload.subtopic || null,
          competency_codes: r.competency_codes || rawPayload.competencyCodes || null,
          allDay: false,
          source: 'POSTGRESQL',
        };
      });

      if (!isSrms) {
        const slotWhereClauses: string[] = [`(ts.colg_cd = $1 OR ts.colg_cd IS NULL)`];
        const slotQueryParams: any[] = [colgcd];
        if (course && course !== 'all') {
          slotQueryParams.push(String(course));
          slotWhereClauses.push(`(ts.course_cd = $${slotQueryParams.length} OR ts.course_cd IS NULL)`);
        }
        if (branch && branch !== 'all') {
          slotQueryParams.push(String(branch));
          slotWhereClauses.push(`(ts.branch_cd = $${slotQueryParams.length} OR ts.branch_cd IS NULL)`);
        }
        if (batch && batch !== 'all') {
          slotQueryParams.push(String(batch));
          slotWhereClauses.push(
            `(ts.batch_cd = $${slotQueryParams.length} OR b.batch_cd::text = $${slotQueryParams.length} OR b.year::text = $${slotQueryParams.length} OR b.code = $${slotQueryParams.length} OR ts.batch_cd IS NULL)`,
          );
        }
        if (sem && sem !== 'all') {
          slotQueryParams.push(String(sem));
          slotWhereClauses.push(`(ts.semester = $${slotQueryParams.length} OR ts.semester IS NULL)`);
        }
        if (sec && sec !== 'all') {
          slotQueryParams.push(String(sec));
          slotWhereClauses.push(
            `(ts.section = $${slotQueryParams.length} OR ts.section IS NULL OR ts.section = '1' OR ts.section = 'A')`,
          );
        }
        if (weekStartIso && weekEndIso) {
          slotQueryParams.push(weekEndIso);
          slotWhereClauses.push(
            `(ts.effective_from IS NULL OR ts.effective_from = '' OR ts.effective_from::date <= $${slotQueryParams.length}::date)`,
          );
          slotQueryParams.push(weekStartIso);
          slotWhereClauses.push(
            `(ts.effective_until IS NULL OR ts.effective_until = '' OR ts.effective_until::date >= $${slotQueryParams.length}::date)`,
          );
        }

        const pgSlots = await this.tenantSchemaService
          .queryInTenant(
            slug,
            `SELECT ts.id, ts.day_of_week, ts.start_time, ts.end_time, ts.room, ts.slot_type,
                    ts.topic, ts.unit_id, ts.unit_name, ts.sub_topics, ts.competency_codes,
                    ts.colg_cd, ts.course_cd, ts.branch_cd, ts.batch_cd, ts.semester, ts.section, ts.description,
                    ts.subject_id, ts.batch_id,
                    f.name AS faculty_name, f.emp_id AS faculty_code,
                    sub.name AS subject_name, sub.code AS subject_code, sub.sub_addinfo AS subject_paper_code
             FROM "${schema}".timetable_slots ts
             LEFT JOIN "${schema}".faculty f ON f.id::text = ts.faculty_id::text
             LEFT JOIN "${schema}".subjects sub ON sub.id::text = ts.subject_id::text
             LEFT JOIN "${schema}".batches b ON b.id::text = ts.batch_id::text
             WHERE ${slotWhereClauses.join(' AND ')}
             ORDER BY ts.day_of_week ASC, ts.start_time ASC`,
            slotQueryParams,
          )
          .catch(() => []);

        const pad = (n: number) => String(n).padStart(2, '0');
        for (const s of pgSlots) {
          const sTime = String(s.start_time || '08:30:00').slice(0, 8);
          const eTime = String(s.end_time || '09:30:00').slice(0, 8);
          const dayVal = Number(s.day_of_week) || 1;
          const dayOffset = dayVal === 7 || dayVal === 0 ? 0 : dayVal;
          const slotWeekDate = new Date(startTimestamp * 1000);
          slotWeekDate.setDate(slotWeekDate.getDate() + dayOffset);
          const [sh, sm] = sTime.split(':').map(Number);
          const [eh, em] = eTime.split(':').map(Number);
          slotWeekDate.setHours(sh || 8, sm || 30, 0, 0);
          const startUnix = Math.floor(slotWeekDate.getTime() / 1000);
          const endSlotDate = new Date(slotWeekDate);
          endSlotDate.setHours(eh || 9, em || 30, 0, 0);
          const endUnix = Math.floor(endSlotDate.getTime() / 1000);
          const ymd = `${slotWeekDate.getFullYear()}-${pad(slotWeekDate.getMonth() + 1)}-${pad(slotWeekDate.getDate())}`;
          const validSubCode = s.subject_code || s.subject_paper_code || '';

          dbEvents.push({
            id: String(s.id),
            postgres_id: String(s.id),
            srms_id: null,
            title: s.description || s.topic || s.subject_name || 'Subject Session',
            description: s.description || s.topic || s.subject_name || 'Subject Session',
            start: startUnix,
            end: endUnix,
            start_str: `${ymd} ${sTime}`,
            end_str: `${ymd} ${eTime}`,
            start_time: sTime,
            end_time: eTime,
            day_of_week: dayVal,
            linkcd: validSubCode,
            subject_code: validSubCode,
            subject_cd: validSubCode,
            sub_cd: validSubCode,
            subject_id: s.subject_id || null,
            batch_id: s.batch_id || null,
            course_cd: s.course_cd || course,
            branch_cd: s.branch_cd || branch,
            batch_cd: s.batch_cd || batch,
            semester: s.semester || sem,
            section: s.section || sec,
            electiveflg: 'N',
            txtG: '0',
            txtSec: s.section || sec,
            empid: s.faculty_code || '',
            colgcd: s.colg_cd || colgcd,
            camera_link: '0',
            room: s.room || 'Room 204',
            unit_id: s.unit_id || null,
            unit_name: s.unit_name || null,
            topic: s.topic || s.subject_name || 'Subject Session',
            sub_topics: s.sub_topics || null,
            competency_codes: s.competency_codes || null,
            subject_name: s.subject_name || s.topic || 'Subject Session',
            faculty_name: s.faculty_name || '',
            slot_type: s.slot_type || 'Lecture',
            slotType: s.slot_type || 'Lecture',
            allDay: false,
            source: 'POSTGRESQL_SLOT',
          });
        }
      }
    } catch (dbErr: any) {
      this.logger.warn(`PostgreSQL timetable fetch warning: ${dbErr?.message}`);
    }

    const normalizeTitle = (t: string) =>
      String(t || '').replace(/\([^)]*\)/g, '').trim().toLowerCase();

    const activeRemoteData = remoteData.filter((item: any) => {
      if (item.Cancel_flg === '1') return false;
      const sid = String(item.id || '');
      if (sid && deletedEventIds.has(sid)) return false;
      return true;
    });

    const pad = (n: number) => String(n).padStart(2, '0');
    const enrichedRemote = activeRemoteData.map((item: any) => {
      const startUnix = this.parseDateToUnix(item.start);
      const endUnix = this.parseDateToUnix(item.end);
      const istStartDate = new Date((startUnix + 19800) * 1000);
      const istEndDate = new Date((endUnix + 19800) * 1000);
      const dayVal =
        item.day_of_week !== undefined && item.day_of_week !== null
          ? Number(item.day_of_week)
          : istStartDate.getUTCDay() === 0
            ? 7
            : istStartDate.getUTCDay();
      const startTimeStr =
        item.start_time ||
        `${pad(istStartDate.getUTCHours())}:${pad(istStartDate.getUTCMinutes())}:${pad(istStartDate.getUTCSeconds())}`;
      const endTimeStr =
        item.end_time ||
        `${pad(istEndDate.getUTCHours())}:${pad(istEndDate.getUTCMinutes())}:${pad(istEndDate.getUTCSeconds())}`;

      const rawTitle = String(item.title || item.description || item.topic || '');
      const facultyMatch = rawTitle.match(/\(([^)]+)\)/);
      const teacher = (
        item.faculty_name ||
        item.EmpName ||
        item.emp_name ||
        (facultyMatch ? facultyMatch[1] : '') ||
        'Faculty Member'
      ).trim();
      const cleanName = rawTitle.replace(/\([^)]*\)/g, '').trim();
      const isLab =
        rawTitle.toLowerCase().includes('lab') || rawTitle.toLowerCase().includes('practical');
      const itemTitleNorm = normalizeTitle(rawTitle);

      const match = dbEvents.find((db) => {
        if (
          item.id &&
          (String(db.srms_id) === String(item.id) ||
            String(db.id) === String(item.id) ||
            String(db.postgres_id) === String(item.id))
        ) {
          return true;
        }
        const sameDay = Number(db.day_of_week) === dayVal;
        const dbStartTime = String(db.start_time || '').slice(0, 5);
        if (sameDay && dbStartTime && startTimeStr.slice(0, 5) === dbStartTime) return true;
        const dbTitleNorm = normalizeTitle(db.title);
        if (Math.abs((db.start || 0) - startUnix) < 1800) {
          if (itemTitleNorm && dbTitleNorm && (itemTitleNorm.includes(dbTitleNorm) || dbTitleNorm.includes(itemTitleNorm))) {
            return true;
          }
          if (String(db.linkcd) === String(item.linkcd)) return true;
        }
        return false;
      });

      return {
        id: String(item.id),
        srms_id: Number(item.id) || null,
        title: rawTitle,
        description: item.description || rawTitle,
        start: startUnix,
        end: endUnix,
        start_time: startTimeStr,
        end_time: endTimeStr,
        day_of_week: dayVal,
        linkcd: item.linkcd || match?.linkcd || '',
        subject_code: match?.subject_code || item.linkcd || '',
        subject_cd: match?.subject_cd || item.linkcd || '',
        sub_cd: match?.sub_cd || item.linkcd || '',
        subject_id: match?.subject_id || null,
        batch_id: match?.batch_id || null,
        course_cd: item.course_cd || match?.course_cd || course,
        branch_cd: item.branch_cd || match?.branch_cd || branch,
        batch_cd: item.batch_cd || match?.batch_cd || batch,
        semester: item.sem || item.semester || match?.semester || sem,
        section: item.sec || match?.section || sec,
        subject_name: match?.subject_name || cleanName || rawTitle,
        faculty_name: match?.faculty_name || teacher,
        faculty_id: String(item.empid || match?.faculty_id || match?.empid || ''),
        room:
          match?.room ||
          item.room ||
          (item.camera_link ? `Room 204 (Cam #${item.camera_link})` : isLab ? 'Comp Lab 2' : 'Room 204'),
        slot_type: isLab ? 'Practical' : 'Lecture',
        slotType: isLab ? 'Practical' : 'Lecture',
        camera_link: match?.camera_link || item.camera_link || '0',
        unit_id: match?.unit_id || item.unit_id || null,
        unit_name: match?.unit_name || item.unit_name || null,
        topic: match?.topic || item.topic || cleanName || rawTitle,
        sub_topics: match?.sub_topics || item.sub_topics || null,
        competency_codes: match?.competency_codes || item.competency_codes || null,
        postgres_id: match?.id,
        Cancel_flg: item.Cancel_flg || '0',
        sec: item.sec || sec,
        grp: item.grp || '0',
        allDay: false,
        source: 'SRMS_PORTAL',
      };
    });

    const activeDbEvents = dbEvents.filter((db: any) => {
      const dbId = String(db.id || '');
      const srmsId = String(db.srms_id || '');
      const pgId = String(db.postgres_id || '');
      if (dbId && deletedEventIds.has(dbId)) return false;
      if (srmsId && deletedEventIds.has(srmsId)) return false;
      if (pgId && deletedEventIds.has(pgId)) return false;
      return true;
    });

    const combined: any[] = [];
    const seenSlots = new Set<string>();
    const getSlotKey = (item: any): string => {
      const startSec = this.parseDateToUnix(item.start);
      const istStartDate = new Date((startSec + 19800) * 1000);
      const dayVal =
        item.day_of_week !== undefined && item.day_of_week !== null
          ? Number(item.day_of_week)
          : istStartDate.getUTCDay() === 0
            ? 7
            : istStartDate.getUTCDay();
      const rawTime = String(item.start_time || item.start_str || '');
      const timeParts = rawTime.includes(':') ? rawTime.split(':') : [];
      const timeStr =
        timeParts.length >= 2
          ? `${timeParts[0].padStart(2, '0')}:${timeParts[1].padStart(2, '0')}`
          : `${String(istStartDate.getUTCHours()).padStart(2, '0')}:${String(istStartDate.getUTCMinutes()).padStart(2, '0')}`;
      return `${dayVal}_${timeStr}`;
    };

    if (isSrms) {
      for (const item of enrichedRemote) {
        const key = getSlotKey(item);
        if (!seenSlots.has(key)) {
          seenSlots.add(key);
          combined.push(item);
        }
      }
      for (const dbItem of activeDbEvents) {
        if (dbItem.source === 'POSTGRESQL') {
          const dbStart = Number(dbItem.start || 0);
          if (dbItem.srms_id && dbStart >= startTimestamp && dbStart <= endTimestamp) {
            const key = getSlotKey(dbItem);
            if (!seenSlots.has(key)) {
              seenSlots.add(key);
              combined.push(dbItem);
            }
          }
        }
      }
    } else {
      for (const dbItem of activeDbEvents) {
        const key = getSlotKey(dbItem);
        if (!seenSlots.has(key)) {
          seenSlots.add(key);
          combined.push(dbItem);
        }
      }
    }

    return {
      success: true,
      data: combined,
      count: combined.length,
      remoteCount: remoteData.length,
      dbCount: dbEvents.length,
    };
  }

  async addEvent(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    body: Record<string, any>,
    queryTenant?: string,
  ): Promise<{ statusCode: number; payload: Record<string, any> }> {
    const improperEvent = body.improperEvent || body;
    const title = String(improperEvent.title || '').trim();
    const description = String(improperEvent.description || '').trim();
    const rawStart = String(improperEvent.start || '').trim();
    const rawEnd = String(improperEvent.end || '').trim();
    const linkcd = String(improperEvent.linkcd || '').trim();
    const electiveflg = String(improperEvent.electiveflg || 'N').trim();
    const txtG = String(improperEvent.txtG || improperEvent.txt_g || '0').trim();
    const txtSec = String(improperEvent.txtSec || improperEvent.txt_sec || '1').trim();
    const empid = String(improperEvent.empid || '').trim();
    const colgcd = String(improperEvent.colgcd || improperEvent.colg_cd || '1').trim();
    const cameraLink = String(improperEvent.CameraLink || improperEvent.camera_link || '0').trim();
    const courseCd = String(improperEvent.course || improperEvent.course_cd || '13').trim();
    const branchCd = String(improperEvent.branch || improperEvent.branch_cd || '1').trim();
    const batchCd = String(improperEvent.batch || improperEvent.batch_cd || '2').trim();
    const semCd = String(improperEvent.sem || improperEvent.sem_cd || improperEvent.semester || '3').trim();
    const unitId = String(improperEvent.unit_id || improperEvent.unitId || '').trim();
    const unitName = String(improperEvent.unit_name || improperEvent.unitName || improperEvent.unit || '').trim();
    const topic = String(improperEvent.topic || '').trim();
    const subTopics = String(improperEvent.sub_topics || improperEvent.subTopics || improperEvent.subtopic || '').trim();
    const competencyCodes = String(improperEvent.competency_codes || improperEvent.competencyCodes || '').trim();

    const startMeta = this.formatToSrmsTimetblDate(rawStart, '08:30');
    const endMeta = this.formatToSrmsTimetblDate(rawEnd, '09:40');

    const evDate = startMeta.date;
    const dow = startMeta.dayOfWeek;
    const diffToMon = evDate.getDate() - (dow === 7 ? 7 : dow) + 1;
    const monDate = new Date(evDate.getFullYear(), evDate.getMonth(), diffToMon);
    const sunDate = new Date(monDate);
    sunDate.setDate(monDate.getDate() + 6);
    const pad = (n: number) => String(n).padStart(2, '0');
    const weekMonStr = `${monDate.getFullYear()}-${pad(monDate.getMonth() + 1)}-${pad(monDate.getDate())}`;
    const weekSunStr = `${sunDate.getFullYear()}-${pad(sunDate.getMonth() + 1)}-${pad(sunDate.getDate())}`;
    const exactDateStr = `${evDate.getFullYear()}-${pad(evDate.getMonth() + 1)}-${pad(evDate.getDate())}`;

    const slug = this.srmsMasterService.resolveScopedSlug(
      verifiedSlug,
      user,
      colgcd,
      queryTenant || improperEvent.tenant || improperEvent.tenantSlug,
    );
    const schema = `tenant_${slug}`;
    const callSrmsApi = isSrmsTenant(slug);
    await this.ensureEventsTables(slug);

    if (callSrmsApi) {
      const alreadySynced = await this.tenantSchemaService
        .queryInTenant(
          slug,
          `SELECT id, srms_id, title, description, start_time, end_time, start_str, end_str, day_of_week, linkcd, electiveflg, txt_g, txt_sec, empid, colg_cd, course_cd, branch_cd, batch_cd, sem_cd, camera_link, unit_id, unit_name, topic, sub_topics, competency_codes, raw_payload
           FROM "${schema}".srms_timetable_events
           WHERE day_of_week = $1
             AND (start_str LIKE '%' || $2 || '%' OR start_time::TIME = $3::TIME)
             AND (colg_cd = $4 OR colg_cd IS NULL)
             AND (course_cd = $5 OR course_cd IS NULL)
             AND (branch_cd = $6 OR branch_cd IS NULL)
             AND (batch_cd = $7 OR batch_cd IS NULL)
             AND (sem_cd = $8 OR sem_cd IS NULL)
             AND (txt_sec = $9 OR txt_sec IS NULL)
             AND (empid = $10 OR empid IS NULL)
             AND srms_id IS NOT NULL AND (srms_id > 0 OR srms_id::text != '')
             AND id::text NOT IN (SELECT event_id FROM "${schema}".deleted_timetable_events)
           ORDER BY created_at DESC LIMIT 1`,
          [
            startMeta.dayOfWeek,
            startMeta.timeStr.slice(0, 5),
            startMeta.timeStr,
            colgcd,
            courseCd,
            branchCd,
            batchCd,
            semCd,
            txtSec,
            empid,
          ],
        )
        .catch(() => []);

      if (alreadySynced && alreadySynced.length > 0) {
        const ev = alreadySynced[0];
        return {
          statusCode: 200,
          payload: {
            success: true,
            message: 'Lecture already synchronized with SRMS.',
            id: Number(ev.srms_id) || ev.srms_id,
            event: ev,
            srms_data: { success: true, id: ev.srms_id, message: 'Already synchronized with SRMS.' },
          },
        };
      }
    }

    const facIdentifier = empid || linkcd;
    if (facIdentifier) {
      const facRows = await this.tenantSchemaService
        .queryInTenant(
          slug,
          `SELECT id, emp_id, name FROM "${schema}".faculty WHERE emp_id = $1 OR id::text = $1 OR name ILIKE $2 LIMIT 1`,
          [facIdentifier, `%${description || title}%`],
        )
        .catch(() => []);

      const targetFacId = facRows[0]?.id ? String(facRows[0].id) : null;
      const targetEmpId = facRows[0]?.emp_id ? String(facRows[0].emp_id) : empid || null;
      const targetFacName =
        facRows[0]?.name ||
        title.match(/\(([^)]+)\)/)?.[1] ||
        description.match(/\(([^)]+)\)/)?.[1] ||
        empid ||
        'Faculty Member';
      const excludeId = String(improperEvent.excludeId || improperEvent.editingSlotId || improperEvent.id || '').trim();
      const excludeDraftId = String(
        improperEvent.excludeDraftId || improperEvent.draftId || body.excludeDraftId || body.draftId || '',
      ).trim();
      const isDraftApproval = Boolean(
        improperEvent.isDraftApproval || improperEvent.isApproval || body.isDraftApproval || body.isApproval || excludeDraftId,
      );

      const [slotClashes, eventClashes, draftClashes] = await Promise.all([
        this.tenantSchemaService
          .queryInTenant(
            slug,
            `SELECT ts.id, ts.start_time, ts.end_time, ts.day_of_week, ts.topic, ts.description,
                    ts.course_cd, ts.branch_cd, ts.batch_cd, ts.semester, ts.section,
                    f.name AS faculty_name, f.emp_id AS faculty_code,
                    sub.name AS subject_name, d.name AS department_name, b.code AS batch_code, b.name AS batch_name
             FROM "${schema}".timetable_slots ts
             LEFT JOIN "${schema}".faculty f ON f.id = ts.faculty_id
             LEFT JOIN "${schema}".subjects sub ON sub.id = ts.subject_id
             LEFT JOIN "${schema}".departments d ON d.id = ts.department_id
             LEFT JOIN "${schema}".batches b ON b.id = ts.batch_id
             WHERE ts.day_of_week = $1
               AND (ts.start_time::TIME < $3::TIME AND ts.end_time::TIME > $2::TIME)
               AND ((ts.effective_from IS NULL OR ts.effective_from::text = '' OR SUBSTRING(ts.effective_from::text FROM 1 FOR 10) <= $9::text)
                 AND (ts.effective_until IS NULL OR ts.effective_until::text = '' OR SUBSTRING(ts.effective_until::text FROM 1 FOR 10) >= $10::text))
               AND ($7::text = '' OR ts.id::text <> $7::text)
               AND ($8::text = '' OR ts.draft_id IS NULL OR ts.draft_id::text <> $8::text)
               AND (ts.faculty_id::text = $4 OR f.emp_id = $5 OR f.name ILIKE $6 OR ts.description ILIKE $6)
             LIMIT 1`,
            [
              startMeta.dayOfWeek,
              startMeta.timeStr,
              endMeta.timeStr,
              targetFacId || '00000000-0000-0000-0000-000000000000',
              targetEmpId || '',
              `%${targetFacName}%`,
              excludeId,
              excludeDraftId,
              weekSunStr,
              weekMonStr,
            ],
          )
          .catch(() => []),
        this.tenantSchemaService
          .queryInTenant(
            slug,
            `SELECT te.id, te.day_of_week, te.title, te.description,
                    te.course_cd, te.branch_cd, te.batch_cd, te.sem_cd AS semester, te.txt_sec AS section,
                    te.start_str, te.end_str, f.name AS faculty_name, f.emp_id AS faculty_code,
                    sub.name AS subject_name, d.name AS department_name
             FROM "${schema}".srms_timetable_events te
             LEFT JOIN "${schema}".faculty f ON (f.emp_id = te.empid OR f.id::text = te.empid)
             LEFT JOIN "${schema}".subjects sub ON (sub.code = te.linkcd OR sub.id::text = te.linkcd)
             LEFT JOIN "${schema}".departments d ON (d.code = te.branch_cd OR d.id::text = te.branch_cd)
             WHERE te.day_of_week = $1
               AND (te.start_str LIKE '% ' || $2 || '%' OR te.start_str LIKE '% ' || $3 || '%' OR (te.start_time::TIME < $5::TIME AND te.end_time::TIME > $4::TIME))
               AND ((te.start_time >= $10::timestamptz AND te.start_time < ($11::date + 1)::timestamptz) OR te.start_str LIKE '%' || $12 || '%' OR (te.start_time IS NULL AND te.start_str IS NULL))
               AND ($9::text = '' OR (te.id::text <> $9::text AND te.srms_id::text <> $9::text))
               AND (te.empid = $6 OR f.emp_id = $6 OR f.id::text = $7 OR f.name ILIKE $8 OR te.description ILIKE $8)
             LIMIT 1`,
            [
              startMeta.dayOfWeek,
              startMeta.timeStr.slice(0, 5),
              startMeta.timeStr.slice(0, 2),
              startMeta.timeStr,
              endMeta.timeStr,
              targetEmpId || '',
              targetFacId || '00000000-0000-0000-0000-000000000000',
              `%${targetFacName}%`,
              excludeId,
              weekMonStr,
              weekSunStr,
              exactDateStr,
            ],
          )
          .catch(() => []),
        isDraftApproval
          ? Promise.resolve([])
          : this.tenantSchemaService
              .queryInTenant(
                slug,
                `SELECT td.id, td.title, td.course_cd, td.branch_cd, td.batch_cd, td.semester, td.section,
                        slot->>'startTime' AS start_time, slot->>'endTime' AS end_time,
                        COALESCE(slot->>'dayOfWeek', slot->>'day_of_week')::int AS day_of_week,
                        COALESCE(slot->>'subjectName', slot->>'subject_name', slot->>'topic') AS subject_name,
                        COALESCE(slot->>'facultyName', slot->>'faculty_name') AS faculty_name,
                        COALESCE(slot->>'facultyEmpId', slot->>'faculty_code', slot->>'empid') AS faculty_code
                 FROM "${schema}".timetable_drafts td, jsonb_array_elements(td.slots) slot
                 WHERE (slot->>'dayOfWeek' = $1::text OR slot->>'day_of_week' = $1::text)
                   AND ((slot->>'startTime')::time < $3::time AND (slot->>'endTime')::time > $2::time)
                   AND ((td.week_start IS NULL OR td.week_start <= $10::date) AND (td.week_end IS NULL OR td.week_end >= $9::date))
                   AND ($7::text = '' OR (slot->>'id' <> $7::text AND td.id::text <> $7::text))
                   AND ($8::text = '' OR td.id::text <> $8::text)
                   AND (slot->>'facultyEmpId' = $5 OR slot->>'faculty_code' = $5 OR slot->>'empid' = $5 OR slot->>'facultyId' = $4 OR slot->>'faculty_id' = $4 OR slot->>'facultyName' ILIKE $6 OR slot->>'faculty_name' ILIKE $6)
                 LIMIT 1`,
                [
                  startMeta.dayOfWeek,
                  startMeta.timeStr,
                  endMeta.timeStr,
                  targetFacId || '00000000-0000-0000-0000-000000000000',
                  targetEmpId || '',
                  `%${targetFacName}%`,
                  excludeId,
                  excludeDraftId,
                  weekMonStr,
                  weekSunStr,
                ],
              )
              .catch(() => []),
      ]);

      const clash = slotClashes?.[0] || eventClashes?.[0] || draftClashes?.[0] || null;
      if (clash) {
        const days = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
        const dayName = days[clash.day_of_week] || `Day ${clash.day_of_week}`;
        let startTimeStr = '08:30';
        let endTimeStr = '09:30';
        if (clash.start_time && clash.end_time) {
          startTimeStr = String(clash.start_time).slice(0, 5);
          endTimeStr = String(clash.end_time).slice(0, 5);
        } else if (clash.start_str) {
          startTimeStr = clash.start_str.match(/\d{1,2}:\d{2}/)?.[0] || startTimeStr;
          endTimeStr = clash.end_str?.match(/\d{1,2}:\d{2}/)?.[0] || endTimeStr;
        }
        const timeRange = `${startTimeStr} - ${endTimeStr}`;
        const fName = clash.faculty_name || targetFacName || 'Faculty Member';
        const cName =
          clash.course_name || clash.department_name
            ? `Course: ${clash.course_name || clash.department_name}`
            : clash.course_cd
              ? `Course: ${clash.course_cd}`
              : 'Course: Academic';
        const bName =
          clash.batch_name || clash.batch_code || clash.batch_cd
            ? `Batch: ${clash.batch_name || clash.batch_code || clash.batch_cd}`
            : 'Batch: Current';
        const semesterName = `Semester: ${clash.semester || clash.sem_cd || '3'}`;
        const secRaw = String(clash.section || clash.txt_sec || '1');
        const secLetter = secRaw === '1' ? 'A' : secRaw === '2' ? 'B' : secRaw === '3' ? 'C' : secRaw === '4' ? 'D' : secRaw;
        const sectionName = `Section: ${secLetter}`;
        const conflictMsg = `${fName} is already assigned to ${cName}, ${bName}, ${semesterName}, ${sectionName} on ${dayName} (${timeRange}). Please select a different time slot or choose another faculty member, or contact the Academic Administrator or Department Clerk to resolve the schedule overlap.`;

        return {
          statusCode: 409,
          payload: {
            success: false,
            error: conflictMsg,
            message: conflictMsg,
            conflict: {
              faculty_name: fName,
              course: cName,
              batch: bName,
              semester: semesterName,
              section: sectionName,
              time: timeRange,
              day: dayName,
            },
          },
        };
      }
    }

    let resolvedLinkcd = linkcd;
    let resolvedEmpid = empid;
    const subCode = String(improperEvent.subjectCode || improperEvent.subject_code || improperEvent.sub_cd || '').trim();
    const subName = String(improperEvent.subjectName || improperEvent.subject_name || title || description || '').trim();
    const facName = String(improperEvent.facultyName || improperEvent.faculty_name || '').trim();

    if (callSrmsApi) {
      try {
        const loadSubs = await fetchSrmsLoadSubjects({
          course: courseCd,
          branch: branchCd,
          batch: batchCd,
          semester: semCd,
          section: txtSec,
          colgcd,
        });
        const match = resolveSrmsSubjectLink(loadSubs, {
          linkcd,
          subjectCode: subCode || linkcd,
          subjectName: subName,
          facultyName: facName,
          empid,
        });
        if (match?.linkcd) {
          resolvedLinkcd = match.linkcd;
          if (!resolvedEmpid && match.empid) resolvedEmpid = match.empid;
        }
        if ((!resolvedLinkcd || resolvedLinkcd === '0') && (subCode || linkcd)) {
          const facList = await fetchSrmsLoadFaculty({
            course: courseCd,
            branch: branchCd,
            batch: batchCd,
            semester: semCd,
            section: txtSec,
            subject: subCode || linkcd,
            start: rawStart || '2026-10-06 08:00:00',
            end: rawEnd || '2026-10-06 09:00:00',
            colgcd,
          });
          if (facList.length > 0) {
            const fMatch =
              facList.find(
                (f: any) =>
                  (empid && String(f.empid).trim().toLowerCase() === empid.toLowerCase()) ||
                  (facName && (f.empname || '').toLowerCase().includes(facName.toLowerCase())) ||
                  (subCode && String(f.sub_cd).trim() === subCode.trim()),
              ) || facList[0];
            if (fMatch?.linkcd) {
              resolvedLinkcd = String(fMatch.linkcd);
              if (fMatch.empid && !resolvedEmpid) resolvedEmpid = String(fMatch.empid);
            }
          }
        }
      } catch {}
    }

    const cleanSubTitle =
      improperEvent.subjectName ||
      improperEvent.subject_name ||
      (title.includes(' - Unit') ? title.split(' - Unit')[0].trim() : title);
    const srmsTitle = cleanSubTitle || title || 'Lecture';
    const srmsDesc = description || `${srmsTitle}${facName ? ' ' + facName : ''}`;

    const srmsPayload = {
      title: srmsTitle,
      description: srmsDesc,
      start: startMeta.formatted,
      end: endMeta.formatted,
      linkcd: resolvedLinkcd,
      electiveflg,
      txtG,
      txtSec,
      empid: resolvedEmpid,
      colgcd,
      CameraLink: cameraLink,
      Cancel_flg: '0',
      cancelflg: '0',
    };

    let srmsResponse: any = null;
    let srmsSuccess = false;
    let srmsId: number | string | null = null;
    let srmsMessage = '';

    if (callSrmsApi) {
      try {
        srmsResponse = await srmsPostDirect('https://myportal.srms.ac.in/srmserp/Timetbl/AddEvent', srmsPayload);
        if (srmsResponse) {
          srmsSuccess = srmsResponse.success === true || (srmsResponse.id && Number(srmsResponse.id) > 0);
          srmsId = srmsResponse.id ?? null;
          srmsMessage = srmsResponse.message || '';
        }
      } catch (err: any) {
        srmsMessage = err?.message || 'SRMS AddEvent failed';
      }

      if (!srmsSuccess) {
        const errMsg = srmsMessage || 'SRMS portal rejected slot. Please try again.';
        return {
          statusCode: 409,
          payload: { success: false, error: errMsg, message: errMsg, srms_data: srmsResponse },
        };
      }
    } else {
      srmsMessage = 'Lecture added successfully (local DB only).';
    }

    const insertRes = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO "${schema}".srms_timetable_events (
        title, description, start_time, end_time, start_str, end_str, day_of_week,
        linkcd, electiveflg, txt_g, txt_sec, empid, colg_cd, course_cd, branch_cd,
        batch_cd, sem_cd, camera_link, unit_id, unit_name, topic, sub_topics, competency_codes, srms_id, raw_payload, created_at, updated_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,NOW(),NOW()
      ) RETURNING *`,
      [
        title,
        description,
        startMeta.iso,
        endMeta.iso,
        startMeta.formatted,
        endMeta.formatted,
        startMeta.dayOfWeek,
        resolvedLinkcd,
        electiveflg,
        txtG,
        txtSec,
        resolvedEmpid,
        colgcd,
        courseCd,
        branchCd,
        batchCd,
        semCd,
        cameraLink,
        unitId || null,
        unitName || null,
        topic || null,
        subTopics || null,
        competencyCodes || null,
        srmsId ? Number(srmsId) : null,
        JSON.stringify({ ...srmsPayload, unitId, unitName, topic, subTopics, competencyCodes, srmsResponse }),
      ],
    );

    const savedRow = insertRes[0];
    if (srmsId || savedRow?.id) {
      await this.tenantSchemaService
        .queryInTenant(
          slug,
          `DELETE FROM "${schema}".deleted_timetable_events WHERE event_id = $1 OR event_id = $2`,
          [String(srmsId || ''), String(savedRow?.id || '')],
        )
        .catch(() => {});
    }

    if (!callSrmsApi) {
      try {
        await this.tenantSchemaService
          .queryInTenant(
            slug,
            `ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS effective_from DATE;
             ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS effective_until DATE;
             ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS unit_id VARCHAR(100);
             ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS unit_name VARCHAR(255);
             ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS topic VARCHAR(255);
             ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS sub_topics VARCHAR(500);
             ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS competency_codes VARCHAR(255);`,
          )
          .catch(() => {});

        const evD = startMeta.date || new Date();
        const evDay = evD.getDay();
        const mon = new Date(evD.getFullYear(), evD.getMonth(), evD.getDate() - evDay + (evDay === 0 ? -6 : 1));
        const sun = new Date(mon);
        sun.setDate(mon.getDate() + 6);
        const effFrom = mon.toISOString().slice(0, 10);
        const effUntil = sun.toISOString().slice(0, 10);

        const existingSlots = await this.tenantSchemaService
          .queryInTenant(
            slug,
            `SELECT id FROM "${schema}".timetable_slots
             WHERE day_of_week = $1 AND start_time::text LIKE $2 || '%'
               AND (colg_cd = $3 OR colg_cd IS NULL) AND (course_cd = $4 OR course_cd IS NULL)
               AND (branch_cd = $5 OR branch_cd IS NULL) AND (batch_cd = $6 OR batch_cd IS NULL)
               AND (semester = $7 OR semester IS NULL) AND (section = $8 OR section IS NULL)
               AND effective_from = $9::date LIMIT 1`,
            [startMeta.dayOfWeek, startMeta.timeStr.slice(0, 5), colgcd, courseCd, branchCd, batchCd, semCd, txtSec, effFrom],
          )
          .catch(() => []);

        if (existingSlots.length > 0) {
          await this.tenantSchemaService.queryInTenant(
            slug,
            `UPDATE "${schema}".timetable_slots SET
              topic = COALESCE($1, topic), unit_id = COALESCE($2, unit_id), unit_name = COALESCE($3, unit_name),
              sub_topics = COALESCE($4, sub_topics), competency_codes = COALESCE($5, competency_codes),
              description = COALESCE($6, description), effective_from = $7::date, effective_until = $8::date
             WHERE id = $9`,
            [topic || title, unitId || null, unitName || null, subTopics || null, competencyCodes || null, description, effFrom, effUntil, existingSlots[0].id],
          );
        } else {
          await this.tenantSchemaService.queryInTenant(
            slug,
            `INSERT INTO "${schema}".timetable_slots (
              day_of_week, start_time, end_time, room, slot_type, topic,
              unit_id, unit_name, sub_topics, competency_codes,
              colg_cd, course_cd, branch_cd, batch_cd, semester, section, description,
              effective_from, effective_until
            ) VALUES ($1,$2,$3,$4,'Lecture',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::date,$18::date)`,
            [
              startMeta.dayOfWeek,
              startMeta.timeStr,
              endMeta.timeStr,
              cameraLink ? `Room (Cam #${cameraLink})` : 'Room 204',
              topic || title,
              unitId || null,
              unitName || null,
              subTopics || null,
              competencyCodes || null,
              colgcd,
              courseCd,
              branchCd,
              batchCd,
              semCd,
              txtSec,
              description,
              effFrom,
              effUntil,
            ],
          );
        }
      } catch {}
    }

    return {
      statusCode: 200,
      payload: {
        success: true,
        message: srmsMessage || 'Lecture added successfully.',
        id: srmsId || savedRow?.id,
        event: savedRow,
        srms_data: srmsResponse,
      },
    };
  }

  async rollbackDeleteAddEvent(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    id: string,
    colgcd = '1',
    queryTenant?: string,
  ) {
    const slug = this.srmsMasterService.resolveScopedSlug(verifiedSlug, user, colgcd, queryTenant);
    const schema = `tenant_${slug}`;
    await this.ensureEventsTables(slug);

    await this.tenantSchemaService
      .queryInTenant(slug, `DELETE FROM "${schema}".srms_timetable_events WHERE id::text = $1 OR srms_id::text = $1`, [id])
      .catch(() => {});
    await this.tenantSchemaService
      .queryInTenant(
        slug,
        `INSERT INTO "${schema}".deleted_timetable_events (event_id, colg_cd) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [id, colgcd],
      )
      .catch(() => {});

    if (isSrmsTenant(slug) && /^\d+$/.test(id)) {
      await srmsPostDirect('https://myportal.srms.ac.in/srmserp/Timetbl/DeleteEvent', {
        id: Number(id),
        colgcd,
      }).catch(() => {});
    }

    return { success: true, message: 'Rollback delete completed' };
  }

  async updateEvent(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    body: Record<string, any>,
    queryTenant?: string,
  ) {
    const eventId = String(body.id || body.eventId || '');
    const title = String(body.title || '0');
    const description = String(body.description || '1');
    const lectFlg = Number(body.LectFlg ?? body.lectFlg ?? 1);
    const suspendreason = String(body.suspendreason || '');
    const colgcd = String(body.colgcd || body.colg_cd || '1');

    const slug = this.srmsMasterService.resolveScopedSlug(
      verifiedSlug,
      user,
      colgcd,
      queryTenant || body.tenant || body.tenantSlug,
    );
    const schema = `tenant_${slug}`;
    const callSrms = isSrmsTenant(slug);

    const topic = body.topic || null;
    const unitName = body.unit_name || body.unitName || null;
    const unitId = body.unit_id || body.unitId || null;
    const subTopics = body.sub_topics || body.subTopics || null;
    const competencyCodes = body.competency_codes || body.competencyCodes || null;
    const room = body.room || null;
    const facultyId = body.faculty_id || body.facultyId || body.empid || null;
    const facultyName = body.faculty_name || body.facultyName || null;
    const subjectId = body.subject_id || body.subjectId || null;
    const subjectName = body.subject_name || body.subjectName || null;

    let srmsResult: any = null;
    if (callSrms) {
      srmsResult = await srmsPost(
        'https://myportal.srms.ac.in/srmserp/timetbl/updateevent',
        { id: eventId, title, description, LectFlg: lectFlg, suspendreason },
        '',
        8000,
      ).catch(() => null);
    }

    await this.tenantSchemaService
      .queryInTenant(
        slug,
        `UPDATE "${schema}".srms_timetable_events
         SET title = CASE WHEN $2 <> '0' THEN $2 ELSE title END,
             description = CASE WHEN $3 <> '1' THEN $3 ELSE description END,
             topic = COALESCE($5, topic), unit_id = COALESCE($6, unit_id), unit_name = COALESCE($7, unit_name),
             sub_topics = COALESCE($8, sub_topics), competency_codes = COALESCE($9, competency_codes), updated_at = NOW()
         WHERE id::text = $1 OR srms_id = $4`,
        [eventId, title, description, Number(eventId) || null, topic, unitId, unitName, subTopics, competencyCodes],
      )
      .catch(() => {});

    await this.tenantSchemaService
      .queryInTenant(
        slug,
        `UPDATE "${schema}".timetable_slots
         SET description = CASE WHEN $2 <> '1' THEN $2 ELSE description END,
             topic = CASE WHEN $3 <> '0' THEN $3 ELSE COALESCE($4, topic) END,
             unit_name = COALESCE($5, unit_name), unit_id = COALESCE($6, unit_id),
             sub_topics = COALESCE($7, sub_topics), competency_codes = COALESCE($8, competency_codes),
             room = COALESCE($9, room), faculty_id = COALESCE($10, faculty_id), subject_id = COALESCE($11, subject_id)
         WHERE id::text = $1 OR draft_id::text = $1`,
        [eventId, description, title, topic, unitName, unitId, subTopics, competencyCodes, room, facultyId, subjectId],
      )
      .catch(() => {});

    try {
      const draftsWithSlots = await this.tenantSchemaService
        .queryInTenant(
          slug,
          `SELECT id, slots FROM "${schema}".timetable_drafts WHERE slots IS NOT NULL AND jsonb_array_length(slots) > 0`,
        )
        .catch(() => []);

      for (const d of draftsWithSlots || []) {
        const raw = typeof d.slots === 'string' ? JSON.parse(d.slots || '[]') : d.slots || [];
        if (Array.isArray(raw)) {
          let updated = false;
          const mapped = raw.map((s: any) => {
            if (String(s.id) === eventId || String(s.postgres_id) === eventId) {
              updated = true;
              return {
                ...s,
                subjectName: subjectName || (title !== '0' ? title : s.subjectName || s.subject_name),
                subject_name: subjectName || (title !== '0' ? title : s.subject_name || s.subjectName),
                topic: topic || (title !== '0' ? title : s.topic),
                description: description !== '1' ? description : s.description,
                unitName: unitName || s.unitName || s.unit_name,
                unit_name: unitName || s.unit_name || s.unitName,
                unitId: unitId || s.unitId || s.unit_id,
                unit_id: unitId || s.unit_id || s.unitId,
                subTopics: subTopics || s.subTopics || s.sub_topics,
                sub_topics: subTopics || s.sub_topics || s.subTopics,
                competencyCodes: competencyCodes || s.competencyCodes || s.competency_codes,
                competency_codes: competencyCodes || s.competency_codes || s.competencyCodes,
                room: room || s.room,
                facultyId: facultyId || s.facultyId || s.faculty_id,
                faculty_id: facultyId || s.faculty_id || s.facultyId,
                facultyName: facultyName || s.facultyName || s.faculty_name,
                faculty_name: facultyName || s.faculty_name || s.facultyName,
              };
            }
            return s;
          });
          if (updated) {
            await this.tenantSchemaService
              .queryInTenant(
                slug,
                `UPDATE "${schema}".timetable_drafts SET slots = $1::jsonb, updated_at = NOW() WHERE id::text = $2`,
                [JSON.stringify(mapped), String(d.id)],
              )
              .catch(() => {});
          }
        }
      }
    } catch {}

    return {
      success: srmsResult?.success ?? true,
      id: srmsResult?.id ?? eventId,
      message:
        srmsResult?.message ||
        `Lecture updated successfully in PostgreSQL${callSrms ? ' & SRMS Portal.' : '.'}`,
      srms_response: srmsResult,
    };
  }

  async deleteEvent(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    body: Record<string, any>,
    queryTenant?: string,
  ) {
    const eventId = String(body.id || body.eventId || '');
    const postgresId = String(body.postgres_id || body.postgresId || '');
    const colgcd = String(body.colgcd || body.colg_cd || '1');
    const dayOfWeek = body.day_of_week !== undefined && body.day_of_week !== null ? Number(body.day_of_week) : null;
    const startTimeStr = body.start_time || body.startTime || null;

    const slug = this.srmsMasterService.resolveScopedSlug(
      verifiedSlug,
      user,
      colgcd,
      queryTenant || body.tenant || body.tenantSlug,
    );
    const schema = `tenant_${slug}`;

    const numId = Number(eventId);
    let numericSrmsId: number | null = !isNaN(numId) && numId > 0 ? numId : null;
    const allMatchedIds = new Set<string>();
    if (eventId) allMatchedIds.add(eventId);
    if (postgresId) allMatchedIds.add(postgresId);

    let discoveredDay: number | null = dayOfWeek;
    let discoveredTime: string | null = startTimeStr ? String(startTimeStr).slice(0, 5) : null;
    let discoveredCourse: string | null = body.course || body.course_cd || null;

    await this.ensureEventsTables(slug);

    const srmsRows = await this.tenantSchemaService
      .queryInTenant(
        slug,
        `SELECT * FROM "${schema}".srms_timetable_events
         WHERE id::text = $1 OR id::text = $2 OR srms_id::text = $1 OR srms_id::text = $2
            OR raw_payload->'srmsResponse'->>'id' = $1 OR raw_payload->'improperEvent'->>'id' = $1 OR raw_payload->>'id' = $1
         LIMIT 1`,
        [eventId, postgresId || eventId],
      )
      .catch(() => []);

    if (srmsRows.length > 0) {
      const r = srmsRows[0];
      allMatchedIds.add(String(r.id));
      const raw = typeof r.raw_payload === 'string' ? JSON.parse(r.raw_payload || '{}') : r.raw_payload || {};
      const candidate = Number(r.srms_id || raw.srmsResponse?.id || raw.improperEvent?.id || raw.id);
      if (!isNaN(candidate) && candidate > 0) {
        numericSrmsId = candidate;
        allMatchedIds.add(String(candidate));
      }
      if (!discoveredDay && r.day_of_week) discoveredDay = Number(r.day_of_week);
      if (!discoveredTime) {
        const t = r.start_str?.split(' ')[1] || (typeof r.start_time === 'string' ? r.start_time.slice(11, 16) : null);
        if (t) discoveredTime = t.slice(0, 5);
      }
      if (!discoveredCourse && r.course_cd) discoveredCourse = String(r.course_cd);
    }

    const pgRows = await this.tenantSchemaService
      .queryInTenant(
        slug,
        `SELECT * FROM "${schema}".timetable_slots WHERE id::text = $1 OR id::text = $2 LIMIT 1`,
        [eventId, postgresId || eventId],
      )
      .catch(() => []);

    if (pgRows.length > 0) {
      const r = pgRows[0];
      allMatchedIds.add(String(r.id));
      if (!discoveredDay && r.day_of_week) discoveredDay = Number(r.day_of_week);
      if (!discoveredTime && r.start_time) discoveredTime = String(r.start_time).slice(0, 5);
      if (!discoveredCourse && r.course_cd) discoveredCourse = String(r.course_cd);
    }

    if (discoveredDay && discoveredTime) {
      const pgMatchParams: any[] = [discoveredDay, discoveredTime, colgcd];
      const pgCourseFilter = discoveredCourse
        ? (pgMatchParams.push(discoveredCourse), `AND (course_cd = $${pgMatchParams.length} OR course_cd IS NULL)`)
        : '';

      const matchingPg = await this.tenantSchemaService
        .queryInTenant(
          slug,
          `SELECT id FROM "${schema}".timetable_slots
           WHERE day_of_week = $1 AND start_time::text LIKE $2 || '%' AND (colg_cd = $3 OR colg_cd IS NULL) ${pgCourseFilter}`,
          pgMatchParams,
        )
        .catch(() => []);
      for (const p of matchingPg) allMatchedIds.add(String(p.id));

      const matchingSrms = await this.tenantSchemaService
        .queryInTenant(
          slug,
          `SELECT id, srms_id, raw_payload FROM "${schema}".srms_timetable_events
           WHERE day_of_week = $1 AND (start_str LIKE '%' || $2 || '%' OR start_time::text LIKE '%' || $2 || '%')
             AND (colg_cd = $3 OR colg_cd IS NULL) ${pgCourseFilter}`,
          pgMatchParams,
        )
        .catch(() => []);

      for (const sm of matchingSrms) {
        allMatchedIds.add(String(sm.id));
        const raw = typeof sm.raw_payload === 'string' ? JSON.parse(sm.raw_payload || '{}') : sm.raw_payload || {};
        const candidate = Number(sm.srms_id || raw.srmsResponse?.id || raw.id);
        if (!isNaN(candidate) && candidate > 0) {
          numericSrmsId = candidate;
          allMatchedIds.add(String(candidate));
        }
      }
    }

    let srmsResult: any = null;
    let srmsDeleteResult: any = null;
    let srmsUpdateResult: any = null;

    if (isSrmsTenant(slug) && numericSrmsId) {
      const srmsCookie = await getSrmsCookies().catch(() => '');
      srmsResult = await srmsPost(
        'https://myportal.srms.ac.in/timetable/master/designtimetable.aspx/deleteEvent',
        { id: numericSrmsId },
        srmsCookie,
        8000,
      ).catch(() => null);

      if (!srmsResult?.d || String(srmsResult.d).toLowerCase().includes('unable')) {
        const alt = await srmsPost(
          'https://myportal.srms.ac.in/timetable/master/designtimetable.aspx/deleteEvent',
          { id: numericSrmsId, colgcd },
          srmsCookie,
          8000,
        ).catch(() => null);
        if (alt?.d && !String(alt.d).toLowerCase().includes('unable')) srmsResult = alt;
      }

      if (!srmsResult?.d || String(srmsResult.d).toLowerCase().includes('unable')) {
        const alt2 = await srmsPost(
          'https://myportal.srms.ac.in/timetable/master/designtimetable.aspx/deleteEvent',
          { improperEvent: { id: numericSrmsId, colgcd } },
          srmsCookie,
          8000,
        ).catch(() => null);
        if (alt2?.d && !String(alt2.d).toLowerCase().includes('unable')) srmsResult = alt2;
      }

      srmsUpdateResult = await srmsPost(
        'https://myportal.srms.ac.in/srmserp/Timetbl/UpdateEvent',
        { id: numericSrmsId, title: '0', description: '1', LectFlg: 0, suspendreason: 'Deleted from timetable designer' },
        srmsCookie,
        8000,
      ).catch(() => null);

      srmsDeleteResult = await srmsPost(
        'https://myportal.srms.ac.in/srmserp/Timetbl/DeleteEvent',
        { id: numericSrmsId },
        srmsCookie,
        8000,
      ).catch(() => null);
    }

    const idArray = Array.from(allMatchedIds);
    for (const matchedId of idArray) {
      await this.tenantSchemaService
        .queryInTenant(
          slug,
          `INSERT INTO "${schema}".deleted_timetable_events (event_id, colg_cd) VALUES ($1, $2) ON CONFLICT (event_id) DO UPDATE SET deleted_at = NOW()`,
          [matchedId, colgcd],
        )
        .catch(() => {});
    }

    const delEventParams: any[] = [idArray];
    let delEventSlotCond = '';
    if (discoveredDay && discoveredTime) {
      delEventParams.push(discoveredDay, discoveredTime, colgcd);
      delEventSlotCond = `OR (day_of_week = $2 AND (start_str LIKE '%' || $3 || '%' OR start_time::text LIKE '%' || $3 || '%') AND colg_cd = $4)`;
    }
    await this.tenantSchemaService
      .queryInTenant(
        slug,
        `DELETE FROM "${schema}".srms_timetable_events
         WHERE id::text = ANY($1::text[]) OR srms_id::text = ANY($1::text[])
            OR raw_payload->'srmsResponse'->>'id' = ANY($1::text[])
            OR raw_payload->'improperEvent'->>'id' = ANY($1::text[])
            OR raw_payload->>'id' = ANY($1::text[]) OR raw_payload->>'eventId' = ANY($1::text[])
            ${delEventSlotCond}`,
        delEventParams,
      )
      .catch(() => {});

    const delSlotParams: any[] = [idArray];
    let delPgSlotCond = '';
    if (discoveredDay && discoveredTime) {
      delSlotParams.push(discoveredDay, discoveredTime, colgcd);
      delPgSlotCond = `OR (day_of_week = $2 AND start_time::text LIKE $3 || '%' AND colg_cd = $4)`;
    }
    await this.tenantSchemaService
      .queryInTenant(
        slug,
        `DELETE FROM "${schema}".timetable_slots WHERE id::text = ANY($1::text[]) ${delPgSlotCond}`,
        delSlotParams,
      )
      .catch(() => {});

    try {
      const draftsWithSlots = await this.tenantSchemaService
        .queryInTenant(
          slug,
          `SELECT id, slots FROM "${schema}".timetable_drafts WHERE slots IS NOT NULL AND jsonb_array_length(slots) > 0`,
        )
        .catch(() => []);

      for (const d of draftsWithSlots || []) {
        const raw = typeof d.slots === 'string' ? JSON.parse(d.slots || '[]') : d.slots || [];
        if (Array.isArray(raw) && raw.length > 0) {
          const filtered = raw.filter((s: any) => {
            const sId = String(s.id || s.postgres_id || '');
            if (idArray.includes(sId)) return false;
            const sDay = Number(s.dayOfWeek ?? s.day_of_week ?? 0);
            const sTime = String(s.startTime || s.start_time || '').slice(0, 5);
            if (discoveredDay && discoveredTime && sDay === discoveredDay && sTime === discoveredTime) {
              return false;
            }
            return true;
          });
          if (filtered.length !== raw.length) {
            if (filtered.length === 0) {
              await this.tenantSchemaService
                .queryInTenant(slug, `DELETE FROM "${schema}".timetable_drafts WHERE id::text = $1`, [String(d.id)])
                .catch(() => {});
            } else {
              await this.tenantSchemaService
                .queryInTenant(
                  slug,
                  `UPDATE "${schema}".timetable_drafts SET slots = $1::jsonb, updated_at = NOW() WHERE id::text = $2`,
                  [JSON.stringify(filtered), String(d.id)],
                )
                .catch(() => {});
            }
          }
        }
      }
      await this.tenantSchemaService
        .queryInTenant(
          slug,
          `DELETE FROM "${schema}".timetable_drafts WHERE slots IS NULL OR jsonb_array_length(slots) = 0 OR slots::text = '[]' OR slots::text = 'null'`,
        )
        .catch(() => {});
    } catch {}

    const isExplicitlyDeleted = !!(srmsResult?.d && !String(srmsResult.d).toLowerCase().includes('unable'));
    const isUpdateSuccess = srmsUpdateResult?.success === true || srmsDeleteResult?.success === true;
    return {
      success: true,
      message: isExplicitlyDeleted
        ? 'Timetable slot deleted from SRMS portal and database.'
        : isUpdateSuccess
          ? 'Timetable slot cancelled on SRMS portal and removed from database.'
          : 'Timetable slot removed from database.',
      d: isExplicitlyDeleted
        ? srmsResult.d
        : isUpdateSuccess
          ? 'Lecture cancelled and removed from SRMS portal.'
          : 'Deleted event from database.',
      srms_response: srmsResult,
      srms_update_response: srmsUpdateResult || srmsDeleteResult,
      srms_deleted: isExplicitlyDeleted || isUpdateSuccess || !numericSrmsId,
      deleted_ids: idArray,
    };
  }

  async copyLecture(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    body: Record<string, any>,
    queryTenant?: string,
  ) {
    const colgcd = String(body.colgcd || '').trim();
    const course = String(body.course || '').trim();
    const batch = String(body.ddl_batch || body.batch || '').trim();
    const branch = String(body.branch || '').trim();
    const sem = String(body.sem || '').trim();
    const sec = String(body.sec || '').trim();
    const FromDate = String(body.FromDate || '').trim();
    const ToDate = String(body.ToDate || '').trim();
    const FromDate1new = String(body.FromDate1new || '').trim();
    const ToDate1new = String(body.ToDate1new || '').trim();

    const slug = this.srmsMasterService.resolveScopedSlug(
      verifiedSlug,
      user,
      colgcd,
      queryTenant || body.tenant || body.tenantSlug,
    );
    const schema = `tenant_${slug}`;
    const callSrmsApi = isSrmsTenant(slug);

    if (callSrmsApi) {
      let rawData = '';
      try {
        const res = await srmsPost(
          'https://myportal.srms.ac.in/SRMSERP/AdminAttendance/CopyLecture',
          { colgcd, course, FromDate, ToDate, FromDate1new, ToDate1new, ddl_batch: batch },
          '',
          15000,
        );
        rawData = typeof res === 'string' ? res.trim() : JSON.stringify(res);
      } catch (err: any) {
        return { success: false, message: `SRMS CopyLecture failed: ${err?.message}` };
      }

      const srmsErrorMsg = rawData.startsWith('Error') ? rawData : null;
      const copiedCount = srmsErrorMsg ? 0 : rawData === '' ? 0 : parseInt(rawData, 10) || 0;
      let syncedCount = 0;

      try {
        const targetStart = Math.floor(new Date(`${FromDate1new}T00:00:00`).getTime() / 1000);
        const targetEnd = Math.floor(new Date(`${ToDate1new}T23:59:59`).getTime() / 1000);
        const remoteSlots = await srmsGetJson(
          `https://myportal.srms.ac.in/timetable/master/JsonResponse.ashx?course=${encodeURIComponent(course)}&batch=${encodeURIComponent(batch)}&branch=${encodeURIComponent(branch)}&sem=${encodeURIComponent(sem)}&sec=${encodeURIComponent(sec)}&colgcd=${encodeURIComponent(colgcd)}&_=${Date.now()}&start=${targetStart}&end=${targetEnd}`,
        );

        if (remoteSlots.length > 0) {
          await this.ensureEventsTables(slug);
          const pad = (n: number) => String(n).padStart(2, '0');
          for (const slot of remoteSlots) {
            if (slot.Cancel_flg === '1') continue;
            const srmsId = Number(slot.id) || null;
            if (!srmsId) continue;

            const existing = await this.tenantSchemaService
              .queryInTenant(slug, `SELECT id FROM "${schema}".srms_timetable_events WHERE srms_id = $1 LIMIT 1`, [srmsId])
              .catch(() => []);
            if (existing.length > 0) {
              syncedCount++;
              continue;
            }

            const startSec = this.parseDateToUnix(slot.start);
            const endSec = this.parseDateToUnix(slot.end);
            const istStart = new Date((startSec + 19800) * 1000);
            const istEnd = new Date((endSec + 19800) * 1000);
            const ymd = `${istStart.getUTCFullYear()}-${pad(istStart.getUTCMonth() + 1)}-${pad(istStart.getUTCDate())}`;
            const startStr = `${ymd} ${pad(istStart.getUTCHours())}:${pad(istStart.getUTCMinutes())}:00 `;
            const endStr = `${ymd} ${pad(istEnd.getUTCHours())}:${pad(istEnd.getUTCMinutes())}:00 `;
            const dayOfWeek = istStart.getUTCDay() === 0 ? 7 : istStart.getUTCDay();
            const title = String(slot.title || slot.description || '');

            await this.tenantSchemaService
              .queryInTenant(
                slug,
                `INSERT INTO "${schema}".srms_timetable_events
                  (title, description, start_time, end_time, start_str, end_str, day_of_week,
                   linkcd, electiveflg, txt_g, txt_sec, colg_cd, course_cd, branch_cd, batch_cd, sem_cd,
                   srms_id, raw_payload, created_at, updated_at)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,NOW(),NOW())`,
                [
                  title,
                  title,
                  new Date(startSec * 1000).toISOString(),
                  new Date(endSec * 1000).toISOString(),
                  startStr,
                  endStr,
                  dayOfWeek,
                  String(slot.linkcd || ''),
                  'N',
                  '0',
                  String(slot.sec || sec),
                  colgcd,
                  course,
                  branch,
                  batch,
                  sem,
                  srmsId,
                  JSON.stringify(slot),
                ],
              )
              .catch(() => {});
            syncedCount++;
          }
        }
      } catch {}

      if (srmsErrorMsg) {
        return {
          success: syncedCount > 0,
          count: 0,
          synced: syncedCount,
          message:
            syncedCount > 0
              ? `⚠️ SRMS: "${srmsErrorMsg}". However, ${syncedCount} existing slot(s) from the target week were found in SRMS and synced to the database — switching to Design tab now.`
              : `❌ SRMS rejected the copy: "${srmsErrorMsg}". Make sure From Date is a Monday and To Date is the Sunday of the same week (exactly 7 days).`,
        };
      }

      return {
        success: true,
        count: copiedCount,
        synced: syncedCount,
        message:
          copiedCount > 0
            ? `✅ Successfully copied ${copiedCount} lecture(s) from ${FromDate}–${ToDate} → ${FromDate1new}–${ToDate1new}. ${syncedCount} slot(s) synced to database.`
            : `ℹ️ Copy request sent (SRMS returned 0 new lectures — target week may already have identical slots). ${syncedCount} slot(s) confirmed in database.`,
      };
    }

    await this.tenantSchemaService
      .queryInTenant(
        slug,
        `ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS effective_from DATE;
         ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS effective_until DATE;
         ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS unit_id VARCHAR(100);
         ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS unit_name VARCHAR(255);
         ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS topic VARCHAR(255);
         ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS sub_topics VARCHAR(500);
         ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS competency_codes VARCHAR(255);`,
      )
      .catch(() => {});

    const sourceRows = await this.tenantSchemaService
      .queryInTenant(
        slug,
        `SELECT * FROM "${schema}".timetable_slots
         WHERE (effective_from IS NULL OR effective_from <= $1::date)
           AND (effective_until IS NULL OR effective_until >= $2::date)`,
        [ToDate, FromDate],
      )
      .catch(() => []);

    let inserted = 0;
    for (const row of sourceRows || []) {
      const existing = await this.tenantSchemaService
        .queryInTenant(
          slug,
          `SELECT id FROM "${schema}".timetable_slots
           WHERE day_of_week = $1 AND start_time::text LIKE $2 || '%' AND effective_from = $3::date LIMIT 1`,
          [row.day_of_week, String(row.start_time).slice(0, 5), FromDate1new],
        )
        .catch(() => []);
      if (existing.length > 0) continue;

      await this.tenantSchemaService
        .queryInTenant(
          slug,
          `INSERT INTO "${schema}".timetable_slots
             (day_of_week, start_time, end_time, room, slot_type, faculty_id, subject_id,
              department_id, batch_id, colg_cd, course_cd, branch_cd, batch_cd, semester, section,
              description, topic, unit_id, unit_name, sub_topics, competency_codes,
              effective_from, effective_until, created_at, updated_at)
           SELECT day_of_week, start_time, end_time, room, slot_type, faculty_id, subject_id,
              department_id, batch_id, colg_cd, course_cd, branch_cd, batch_cd, semester, section,
              description, NULL, NULL, NULL, NULL, NULL,
              $1::date, $2::date, NOW(), NOW()
           FROM "${schema}".timetable_slots WHERE id = $3`,
          [FromDate1new, ToDate1new, row.id],
        )
        .catch(() => {});
      inserted++;
    }

    return {
      success: true,
      count: inserted,
      synced: inserted,
      message: `Copied ${inserted} slot(s) from ${FromDate}–${ToDate} → ${FromDate1new}–${ToDate1new} in PostgreSQL. Schedule preserved and curriculum topics cleared for faculty planning.`,
    };
  }
}
