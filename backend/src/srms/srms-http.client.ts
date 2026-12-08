import * as https from 'https';
import * as fs from 'fs';

export const SRMS_COLLEGE_SLUG_MAP: Record<string, string> = {
  '1': 'srms-cet-bareilly',
  '2': 'srms-cetr-bareilly',
  '3': 'srms-cet-unnao',
  '4': 'srms-college-of-law',
  '5': 'srms-ibs-lucknow',
  '6': 'srms-iahs-bareilly',
  '7': 'srms-trust-bareilly',
  '8': 'srms-nursing-school',
  '9': 'srms-nursing-college',
  '10': 'srms-riddhima-bareilly',
  '11': 'srms-ims',
  '12': 'srms-college-of-nursing-paramedical-sciences-unnao',
  '13': 'srms-quiz-panel',
  '14': 'srms-cricket-academy',
};

let _sharedSrmsAgent: https.Agent | null = null;
let _freshSrmsAgent: https.Agent | null = null;

function buildPortalTlsAgent(keepAlive: boolean): https.Agent {
  const caPath = process.env.PORTAL_CA_CERT_PATH || process.env.SRMS_CA_CERT_PATH;
  const ca = caPath && fs.existsSync(caPath) ? fs.readFileSync(caPath, 'utf8') : undefined;
  return new https.Agent({
    keepAlive,
    maxSockets: keepAlive ? 10 : 25,
    maxFreeSockets: keepAlive ? 5 : 0,
    scheduling: 'lifo',
    rejectUnauthorized: true,
    ...(ca ? { ca } : {}),
  });
}

export function getPortalTlsAgent(): https.Agent {
  if (_sharedSrmsAgent) return _sharedSrmsAgent;
  _sharedSrmsAgent = buildPortalTlsAgent(true);
  return _sharedSrmsAgent;
}

function getFreshPortalTlsAgent(): https.Agent {
  if (_freshSrmsAgent) return _freshSrmsAgent;
  _freshSrmsAgent = buildPortalTlsAgent(false);
  return _freshSrmsAgent;
}

function isSocketResetError(err: any, req?: { reusedSocket?: boolean }): boolean {
  const msg = String(err?.message || '');
  const isReset = err?.code === 'ECONNRESET' || /socket hang up/i.test(msg);
  if (!isReset) return false;
  return Boolean(req?.reusedSocket || err?.code === 'ECONNRESET');
}

export function isSrmsTenant(tenantSlug?: string | null): boolean {
  if (!tenantSlug || typeof tenantSlug !== 'string') return false;
  const clean = tenantSlug
    .toLowerCase()
    .replace(/^tenant_/, '')
    .replace(/^tenant-/, '')
    .trim();
  return clean.includes('srms');
}

export function assertValidSchemaSlug(slug: string): string {
  const clean = String(slug || '')
    .toLowerCase()
    .trim()
    .replace(/^tenant_/, '')
    .replace(/^tenant-/, '');
  if (!clean || !/^[a-z0-9-]+$/.test(clean)) {
    throw new Error(`Invalid tenant slug format: '${slug}'`);
  }
  return clean;
}

export async function srmsPost(
  urlPath: string,
  payload: Record<string, any> = {},
  cookieHeader?: string,
  timeoutMs = 25000,
): Promise<any> {
  const fullUrl = urlPath.startsWith('http')
    ? urlPath
    : `https://myportal.srms.ac.in/SRMSERP/${urlPath.replace(/^\//, '')}`;
  const urlObj = new URL(fullUrl);
  const postData = JSON.stringify(payload);

  const attemptRequest = (useFreshSocket: boolean): Promise<any> =>
    new Promise((resolve, reject) => {
      const headers: Record<string, string | number> = {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(postData),
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)',
      };
      if (cookieHeader) {
        headers['Cookie'] = cookieHeader;
        headers['X-Requested-With'] = 'XMLHttpRequest';
      }

      const req = https.request(
        {
          hostname: urlObj.hostname,
          port: 443,
          path: urlObj.pathname + urlObj.search,
          method: 'POST',
          agent: useFreshSocket ? getFreshPortalTlsAgent() : getPortalTlsAgent(),
          headers,
          timeout: timeoutMs,
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => {
            data += chunk;
          });
          res.on('end', () => {
            try {
              resolve(JSON.parse(data));
            } catch {
              resolve(data);
            }
          });
        },
      );

      req.on('error', (err) => {
        if (!useFreshSocket && isSocketResetError(err, req)) {
          attemptRequest(true).then(resolve, reject);
          return;
        }
        reject(err);
      });
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('SRMS Portal request timed out'));
      });

      req.write(postData);
      req.end();
    });

  return attemptRequest(false);
}

export async function srmsFetch(url: string, init: RequestInit = {}, timeoutMs = 20000): Promise<Response> {
  const urlObj = new URL(url);
  const postData = (init.body as string) || '';
  const method = (init.method || 'POST').toUpperCase();

  const attemptRequest = (useFreshSocket: boolean): Promise<Response> =>
    new Promise<Response>((resolve, reject) => {
      const options: https.RequestOptions = {
        hostname: urlObj.hostname,
        port: 443,
        path: urlObj.pathname + urlObj.search,
        method,
        agent: useFreshSocket ? getFreshPortalTlsAgent() : getPortalTlsAgent(),
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData),
          ...((init.headers as Record<string, string>) || {}),
        },
        timeout: timeoutMs,
      };
      const req = https.request(options, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          resolve(
            new Response(data, {
              status: res.statusCode || 200,
              headers: res.headers as any,
            }),
          );
        });
      });
      req.on('error', (err) => {
        if (!useFreshSocket && isSocketResetError(err, req)) {
          attemptRequest(true).then(resolve, reject);
          return;
        }
        reject(err);
      });
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('SRMS request timed out'));
      });
      if (postData) req.write(postData);
      req.end();
    });

  return attemptRequest(false);
}

export async function srmsPostDirect(
  fullUrl: string,
  payload: Record<string, any> = {},
  cookieHeader?: string,
): Promise<any> {
  return srmsPost(fullUrl, payload, cookieHeader, 30000);
}

export function getSrmsCookies(): Promise<string> {
  return new Promise((resolve) => {
    const req = https.request(
      {
        hostname: 'myportal.srms.ac.in',
        port: 443,
        path: '/SRMSERP/Home/Index',
        method: 'GET',
        agent: getPortalTlsAgent(),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
        timeout: 4000,
      },
      (res) => {
        const cookies = (res.headers['set-cookie'] || [])
          .map((c) => c.split(';')[0])
          .join('; ');
        resolve(cookies);
      },
    );
    req.on('error', () => resolve(''));
    req.on('timeout', () => {
      req.destroy();
      resolve('');
    });
    req.end();
  });
}

export function safeParseSrmsArray(raw: string): any[] {
  const trimmed = String(raw || '').trim();
  if (!trimmed || !trimmed.startsWith('[')) return [];
  try {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    // Attempt minimal JSON normalization without eval/Function
    try {
      const normalized = trimmed
        .replace(/,\s*([}\]])/g, '$1')
        .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":');
      const parsed = JSON.parse(normalized);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
}

export function srmsGetJson(urlStr: string, timeoutMs = 10000): Promise<any[]> {
  const attemptGet = (useFreshSocket: boolean): Promise<any[]> =>
    new Promise((resolve) => {
      try {
        const urlObj = new URL(urlStr);
        const req = https.request(
          {
            hostname: urlObj.hostname,
            port: 443,
            path: urlObj.pathname + urlObj.search,
            method: 'GET',
            agent: useFreshSocket ? getFreshPortalTlsAgent() : getPortalTlsAgent(),
            headers: {
              Accept: 'application/json, text/javascript, */*; q=0.01',
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)',
            },
            timeout: timeoutMs,
          },
          (res) => {
            let data = '';
            res.on('data', (chunk) => {
              data += chunk;
            });
            res.on('end', () => {
              resolve(safeParseSrmsArray(data));
            });
          },
        );
        req.on('error', (err) => {
          if (!useFreshSocket && isSocketResetError(err, req)) {
            attemptGet(true).then(resolve);
            return;
          }
          resolve([]);
        });
        req.on('timeout', () => {
          req.destroy();
          resolve([]);
        });
        req.end();
      } catch {
        resolve([]);
      }
    });

  return attemptGet(false);
}

const _loadSubjectCache = new Map<string, { timestamp: number; data: any[] }>();

export async function fetchSrmsLoadSubjects(params: {
  course: string | number;
  branch?: string | number;
  batch?: string | number;
  semester?: string | number;
  section?: string | number;
  colgcd?: string | number;
}): Promise<any[]> {
  const c = Number(params.course) || 13;
  const br = Number(params.branch) || 1;
  const bat = Number(params.batch) || 2;
  const sem = Number(params.semester) || 3;
  const sec = Number(params.section) || 1;
  const colg = Number(params.colgcd) || 1;

  const cacheKey = `${c}-${br}-${bat}-${sem}-${sec}-${colg}`;
  const cached = _loadSubjectCache.get(cacheKey);
  const now = Date.now();
  if (cached && now - cached.timestamp < 60000) {
    return cached.data;
  }

  try {
    const json = await srmsPost(
      'https://myportal.srms.ac.in/timetable/services/EmployeeInfo.asmx/Loadsubject',
      { course: c, branch: br, batch: bat, semester: sem, section: sec, colgcd: colg },
      '',
      10000,
    );
    const list =
      json && json.d !== undefined
        ? typeof json.d === 'string'
          ? JSON.parse(json.d)
          : json.d
        : json;
    const arr = Array.isArray(list) ? list : [];
    _loadSubjectCache.set(cacheKey, { timestamp: now, data: arr });
    return arr;
  } catch {
    return [];
  }
}

export async function fetchSrmsLoadFaculty(params: {
  course: string | number;
  branch?: string | number;
  batch?: string | number;
  semester?: string | number;
  section?: string | number;
  subject?: string | number;
  start?: string;
  end?: string;
  colgcd?: string | number;
}): Promise<any[]> {
  try {
    const json = await srmsPost(
      'https://myportal.srms.ac.in/timetable/services/EmployeeInfo.asmx/LoadFaculty',
      {
        course: String(params.course || '1'),
        branch: Number(params.branch) || 1,
        batch: Number(params.batch) || 17,
        semester: Number(params.semester) || 5,
        section: Number(params.section) || 1,
        subject: String(params.subject || ''),
        start: params.start || '2026-10-06 08:00:00',
        end: params.end || '2026-10-06 09:00:00',
        colgcd: String(params.colgcd || '1'),
      },
      '',
      10000,
    );
    const list =
      json && json.d !== undefined
        ? typeof json.d === 'string'
          ? JSON.parse(json.d)
          : json.d
        : json;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function getAcronym(str: string): string {
  const stopWords = new Set(['and', '&', 'of', 'in', 'the', 'for', 'to']);
  return (str || '')
    .split(/[\s_-]+/)
    .filter((w) => !stopWords.has(w.toLowerCase()))
    .map((w) => w[0])
    .join('')
    .toLowerCase();
}

export function resolveSrmsSubjectLink(
  subjects: any[],
  options: {
    linkcd?: string | number;
    subjectCode?: string;
    subjectName?: string;
    facultyName?: string;
    empid?: string;
    isLab?: boolean;
    isTutorial?: boolean;
  },
): { linkcd: string; sub_cd?: string; empid?: string; sub_name?: string } | null {
  if (!Array.isArray(subjects) || subjects.length === 0) return null;

  const linkStr = String(options.linkcd || '').trim();
  if (linkStr && linkStr !== '0') {
    const byLink = subjects.find((s) => String(s.linkcd) === linkStr);
    if (byLink) {
      return {
        linkcd: String(byLink.linkcd),
        sub_cd: byLink.sub_cd,
        empid: byLink.empid,
        sub_name: byLink.sub_name,
      };
    }
  }

  const codeCandidate = options.subjectCode || (linkStr !== '0' ? linkStr : '');
  if (codeCandidate) {
    const bySubCd = subjects.find(
      (s) =>
        String(s.sub_cd) === String(codeCandidate) ||
        String(s.sub_addinfo).trim() === String(codeCandidate).trim(),
    );
    if (bySubCd) {
      return {
        linkcd: String(bySubCd.linkcd),
        sub_cd: bySubCd.sub_cd,
        empid: bySubCd.empid,
        sub_name: bySubCd.sub_name,
      };
    }
  }

  const cleanName = (options.subjectName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const acronym = getAcronym(options.subjectName || '');
  const cleanEmpid = String(options.empid || '').trim().toLowerCase();
  const cleanFacName = (options.facultyName || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  if (cleanEmpid) {
    const facMatches = subjects.filter(
      (s) => String(s.empid).trim().toLowerCase() === cleanEmpid,
    );
    if (facMatches.length === 1) {
      return {
        linkcd: String(facMatches[0].linkcd),
        sub_cd: facMatches[0].sub_cd,
        empid: facMatches[0].empid,
        sub_name: facMatches[0].sub_name,
      };
    }
    if (facMatches.length > 1) {
      const subTitleOnly = (options.subjectName || '').toLowerCase();
      const isLab = options.isLab || subTitleOnly.includes('lab');
      const isTut = options.isTutorial || subTitleOnly.includes('tut');
      const byType = facMatches.filter((s) => {
        const sName = (s.sub_name || '').toLowerCase();
        if (isLab) return sName.includes('lab');
        if (isTut) return sName.includes('tut');
        return !sName.includes('lab') && !sName.includes('tut');
      });
      const picked = byType.length > 0 ? byType[0] : facMatches[0];
      return {
        linkcd: String(picked.linkcd),
        sub_cd: picked.sub_cd,
        empid: picked.empid,
        sub_name: picked.sub_name,
      };
    }
  }

  for (const s of subjects) {
    const sRawTitle = (s.sub_name || '').split('(')[0].trim().toLowerCase();
    const sClean = sRawTitle.replace(/[^a-z0-9]/g, '');
    const sAcronym = getAcronym(sRawTitle);
    if (
      sClean === cleanName ||
      sClean === acronym ||
      sAcronym === acronym ||
      (cleanName && sClean && (sClean.includes(cleanName) || cleanName.includes(sClean)))
    ) {
      return {
        linkcd: String(s.linkcd),
        sub_cd: s.sub_cd,
        empid: s.empid,
        sub_name: s.sub_name,
      };
    }
  }

  if (cleanFacName) {
    for (const s of subjects) {
      const sEmp = (s.empname || s.EmpName || s.sub_name || '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
      if (sEmp && (sEmp.includes(cleanFacName) || cleanFacName.includes(sEmp))) {
        return {
          linkcd: String(s.linkcd),
          sub_cd: s.sub_cd,
          empid: s.empid,
          sub_name: s.sub_name,
        };
      }
    }
  }

  return null;
}
