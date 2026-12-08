'use client';

import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

// Global in-memory cache preserved across mounts, route transitions, and re-renders
const sidebarPermissionsCache = new Map<string, { keys: string[]; timestamp: number }>();
const PERMS_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes so sidebar never refreshes on navigation (invalidated on permissionsUpdated/tenantChange/storage)

let persistedMisReportsOpen = true;
let persistedMedicalLogbookOpen = true;
let persistedSidebarScrollTop = 0;

function resolveSidebarTenantSlug(): string {
  if (typeof window === 'undefined') return '';
  let rawSlug =
    localStorage.getItem('tenantSlug') ||
    localStorage.getItem('selectedTenant') ||
    localStorage.getItem('institutionSlug') ||
    localStorage.getItem('tenant') ||
    '';

  try {
    const rawUser = localStorage.getItem('user');
    if (rawUser) {
      const u = JSON.parse(rawUser);
      if (u.tenantSlug) rawSlug = u.tenantSlug;
      else if (u.firm_slug) rawSlug = u.firm_slug;
      else if (u.firm_id) rawSlug = u.firm_id;
    }
  } catch {}

  if (!rawSlug) {
    const colgCd = localStorage.getItem('colg_cd');
    if (colgCd) rawSlug = colgCd;
  }

  const cleanSlug = rawSlug.toLowerCase().trim().replace(/^tenant_/, '').replace(/^tenant-/, '');
  if (!cleanSlug) return 'srms-cet-bareilly';
  if (cleanSlug === '1' || cleanSlug === 'srms' || cleanSlug === 'srms-cet' || cleanSlug === 'cet') return 'srms-cet-bareilly';
  if (cleanSlug === '2' || cleanSlug === 'srms-cetr' || cleanSlug === 'srms-cetr-bareilly') return 'srms-cetr-bareilly';
  if (cleanSlug === '11' || cleanSlug === 'srms-ims' || cleanSlug === 'ims') return 'srms-ims';
  if (cleanSlug === '3' || cleanSlug === 'srms-ibs' || cleanSlug === 'srms-ibs-lucknow') return 'srms-ibs-lucknow';
  if (cleanSlug === '4' || cleanSlug === 'srms-iahs' || cleanSlug === 'srms-iahs-bareilly') return 'srms-iahs-bareilly';
  return cleanSlug;
}

interface SidebarProps {
  role?: 'student' | 'faculty' | 'admin' | 'warden' | 'clerk' | 'superadmin' | 'owner' | 'hod' | 'dqac';
}

export default function Sidebar({ role: propRole }: SidebarProps) {
  const pathname = usePathname();
  const [activeSessionRole, setActiveSessionRole] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('role') || '').toLowerCase();
    }
    return '';
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const r = (localStorage.getItem('role') || '').toLowerCase();
      if (r && r !== activeSessionRole) {
        setActiveSessionRole(r);
      }
    }
  }, [activeSessionRole]);

  // Determine effective sidebar role:
  // If active user is DQAC, retain DQAC sidebar
  // If active user is HOD, retain the HOD sidebar when visiting HOD or shared Faculty routes
  // If active user is CLERK, retain Clerk sidebar on Clerk or shared routes
  let role = propRole || 'student';
  if (activeSessionRole === 'dqac' && (propRole === 'faculty' || propRole === 'dqac' || !propRole || pathname?.includes('/dqac') || pathname?.includes('/faculty') || pathname?.includes('/hod'))) {
    role = 'dqac';
  } else if (activeSessionRole === 'hod' && (propRole === 'faculty' || !propRole || pathname?.includes('/faculty') || pathname?.includes('/hod'))) {
    role = 'hod';
  } else if (activeSessionRole === 'clerk' && (propRole === 'faculty' || propRole === 'clerk' || !propRole || pathname?.includes('/clerk') || pathname?.includes('/subject-linker') || pathname?.includes('/staff-master') || pathname?.includes('/student-master') || pathname?.includes('/repository'))) {
    role = 'clerk';
  } else if (!propRole) {
    role =
      pathname?.includes('/dqac')
        ? 'dqac'
        : pathname?.includes('/hod')
        ? 'hod'
        : pathname?.includes('/clerk')
        ? 'clerk'
        : pathname?.includes('/faculty')
        ? 'faculty'
        : pathname?.includes('/admin')
        ? 'admin'
        : pathname?.includes('/warden')
        ? 'warden'
        : pathname?.includes('/owner') || pathname?.includes('/superadmin')
        ? 'owner'
        : 'student';
  }
  const [misReportsOpen, setMisReportsOpenState] = useState<boolean>(() => persistedMisReportsOpen);
  const setMisReportsOpen = (val: boolean | ((prev: boolean) => boolean)) => {
    setMisReportsOpenState((prev) => {
      const next = typeof val === 'function' ? val(prev) : val;
      persistedMisReportsOpen = next;
      return next;
    });
  };
  const [medicalLogbookOpen, setMedicalLogbookOpenState] = useState<boolean>(() => persistedMedicalLogbookOpen);
  const setMedicalLogbookOpen = (val: boolean | ((prev: boolean) => boolean)) => {
    setMedicalLogbookOpenState((prev) => {
      const next = typeof val === 'function' ? val(prev) : val;
      persistedMedicalLogbookOpen = next;
      return next;
    });
  };
  const [isDesktopCollapsed, setIsDesktopCollapsed] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('sidebarCollapsed') === 'true';
    }
    return false;
  });

  const toggleDesktopSidebar = (collapsed: boolean) => {
    setIsDesktopCollapsed(collapsed);
    if (typeof window !== 'undefined') {
      localStorage.setItem('sidebarCollapsed', String(collapsed));
    }
  };
  const [collegeDisplayName, setCollegeDisplayName] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const stored =
        localStorage.getItem('college_name') ||
        localStorage.getItem('tenantName') ||
        localStorage.getItem('colg_name') ||
        localStorage.getItem('collegeName');
      if (stored) return stored.toUpperCase();
    }
    return '';
  });
  const [collegeLogoUrl, setCollegeLogoUrl] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const directLogo =
        localStorage.getItem('college_logo') ||
        localStorage.getItem('collegeLogo') ||
        localStorage.getItem('colg_logo') ||
        localStorage.getItem('logo_url') ||
        localStorage.getItem('tenant_logo');
      if (directLogo) return directLogo;
      try {
        const rawColg = localStorage.getItem('college') || localStorage.getItem('selectedTenantData');
        if (rawColg) {
          const colgObj = JSON.parse(rawColg);
          if (colgObj.logo_url) return colgObj.logo_url;
          if (colgObj.theme_config?.logo_url) return colgObj.theme_config.logo_url;
        }
      } catch {}
      const rawSlug = (localStorage.getItem('tenantSlug') || '').toLowerCase();
      if (rawSlug.includes('mdis')) return '/images/mdis-logo.png';
      if (rawSlug.includes('srms')) return '/srms-logo.png';
    }
    return null;
  });
  const [enabledKeys, setEnabledKeys] = useState<string[] | null>(() => {
    if (typeof window !== 'undefined') {
      const cleanSlug = resolveSidebarTenantSlug();
      const targetRole = (role || propRole || localStorage.getItem('role') || 'student').toUpperCase();
      const cacheKey = `${cleanSlug}:${targetRole}`;

      const cached = sidebarPermissionsCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < PERMS_CACHE_TTL_MS) {
        return cached.keys;
      }

      try {
        const stored = sessionStorage.getItem(`med_sidebar_perms_${cacheKey}`);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Date.now() - parsed.timestamp < PERMS_CACHE_TTL_MS) {
            sidebarPermissionsCache.set(cacheKey, parsed);
            return parsed.keys;
          }
        }
      } catch {}
    }
    return null;
  });
  const [isMobileOpen, setIsMobileOpen] = useState<boolean>(false);
  const [isMedicalModule, setIsMedicalModule] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const rawSlug = (localStorage.getItem('tenantSlug') || '').toLowerCase();
      const storedModuleType = localStorage.getItem('timetable_module_type');
      const storedFirmMode = localStorage.getItem('firm_mode');
      return (
        storedModuleType === 'MEDICAL' ||
        storedFirmMode === 'MED' ||
        rawSlug.includes('ims') ||
        rawSlug.includes('med') ||
        rawSlug.includes('iahs') ||
        rawSlug.includes('nursing') ||
        rawSlug.includes('ayush') ||
        rawSlug === 'rmribar' ||
        rawSlug === 'rmch-bareilly'
      );
    }
    return false;
  });
  const [currentTenantSlug, setCurrentTenantSlug] = useState<string>(() => resolveSidebarTenantSlug());

  const loadPermissionsAndBranding = () => {
    if (typeof window === 'undefined') return;

    // 1. Check user profile object from localStorage
    let userBrandName = '';
    let userFirmMode = '';
    let userTimetableModule = '';
    try {
      const rawUser = localStorage.getItem('user');
      if (rawUser) {
        const u = JSON.parse(rawUser);
        const userName = (u.name || '').toLowerCase();
        const userEmail = (u.email || '').toLowerCase();
        const userFirm =
          u.firm_name ||
          u.firmName ||
          u.organization ||
          u.company ||
          u.institution ||
          u.collegeName ||
          u.tenantName;
        userFirmMode = u.firm_mode || u.firmMode || '';
        userTimetableModule = u.timetable_module_type || u.timetableModuleType || '';

        if (userFirm) {
          userBrandName = userFirm;
        } else if (userName.includes('nornx') || userEmail.includes('nornx')) {
          userBrandName = 'NORNX PLATFORM';
        }
      }
    } catch {}

    const storedFirmName = localStorage.getItem('firm_name') || localStorage.getItem('company_name');
    const rawSlug = localStorage.getItem('tenantSlug') || localStorage.getItem('selectedTenant') || '';
    const slug = rawSlug.toLowerCase().trim().replace(/^tenant_/, '').replace(/^tenant-/, '');
    const colgCd = localStorage.getItem('colg_cd');
    const storedName =
      localStorage.getItem('college_name') ||
      localStorage.getItem('colg_name') ||
      localStorage.getItem('tenantName') ||
      localStorage.getItem('collegeName');
    const storedModuleType = localStorage.getItem('timetable_module_type') || userTimetableModule;
    const storedFirmMode = localStorage.getItem('firm_mode') || userFirmMode;

    const isMed =
      storedModuleType === 'MEDICAL' ||
      storedFirmMode === 'MED' ||
      slug.includes('ims') ||
      slug.includes('med') ||
      slug.includes('iahs') ||
      slug.includes('nursing') ||
      slug.includes('ayush') ||
      slug === 'rmribar' ||
      slug === 'rmch-bareilly';

    setIsMedicalModule(isMed);
    
    if (role === 'owner' || role === 'superadmin') {
      if (userBrandName) {
        setCollegeDisplayName(userBrandName.toUpperCase());
      } else if (storedFirmName) {
        setCollegeDisplayName(storedFirmName.toUpperCase());
      } else if (storedName) {
        setCollegeDisplayName(storedName.toUpperCase());
      } else if (slug && !slug.includes('srms-cet')) {
        setCollegeDisplayName(slug.replace(/^tenant[_-]/, '').replace(/[-_]/g, ' ').toUpperCase());
      } else {
        setCollegeDisplayName(storedName?.toUpperCase() || 'UNICAMPUS PLATFORM');
      }
    } else {
      let resolvedName = '';

      // 1. Rajshree Institutions
      if (slug === 'rimt-bareilly' || slug.includes('rimt')) {
        resolvedName = storedName || userBrandName || 'RAJSHREE INSTITUTE OF MANAGEMENT & TECHNOLOGY';
      } else if (slug === 'rmribar' || slug.includes('rajshree')) {
        resolvedName = storedName || userBrandName || 'RAJSHREE MEDICAL RESEARCH INSTITUTE & HOSPITAL';
      } else if (slug === 'rmch-bareilly' || slug.includes('rmch')) {
        resolvedName = storedName || userBrandName || 'ROHILKHAND MEDICAL COLLEGE & HOSPITAL';
      } else if (slug === 'apex-tech' || slug.includes('apex')) {
        resolvedName = storedName || userBrandName || 'APEX INSTITUTE OF TECHNOLOGY & MANAGEMENT';
      } else if (slug === 'mdis' || slug.includes('mdis')) {
        resolvedName = storedName || userBrandName || 'MDIS';
      } else if (slug === 'unicamp-med') {
        resolvedName = storedName || userBrandName || 'UNICAMPUS MEDICAL COLLEGE & HOSPITAL';
      } else if (slug.startsWith('srms') || slug.includes('srms')) {
        // 2. SRMS Institutions (strictly scoped to SRMS tenants)
        if (slug === 'srms-cet-bareilly' || slug.includes('cet-bareilly') || colgCd === '1') {
          resolvedName = storedName || 'SRMS CET, BAREILLY';
        } else if (slug === 'srms-cetr-bareilly' || slug.includes('cetr-bareilly') || colgCd === '2') {
          resolvedName = storedName || 'SRMS CETR, BAREILLY';
        } else if (slug === 'srms-ims' || slug.includes('ims') || colgCd === '11') {
          resolvedName = storedName || 'SRMS IMS, BAREILLY';
        } else if (slug === 'srms-ibs-lucknow') {
          resolvedName = storedName || 'SRMS IBS, LUCKNOW';
        } else if (slug === 'srms-iahs-bareilly') {
          resolvedName = storedName || 'SRMS IAHS, BAREILLY';
        } else if (slug === 'srms-trust-bareilly') {
          resolvedName = storedName || 'SRMS TRUST, BAREILLY';
        } else if (slug === 'srms-nursing-school') {
          resolvedName = storedName || 'SRMS NURSING SCHOOL';
        } else if (slug === 'srms-nursing-college') {
          resolvedName = storedName || 'SRMS NURSING COLLEGE';
        } else if (slug === 'srms-riddhima-bareilly') {
          resolvedName = storedName || 'SRMS RIDDHIMA, BAREILLY';
        } else if (slug === 'srms-college-of-nursing-paramedical-sciences-unnao') {
          resolvedName = storedName || 'SRMS COLLEGE OF NURSING & PARAMEDICAL';
        } else if (slug === 'srms-quiz-panel') {
          resolvedName = storedName || 'SRMS QUIZ PANEL';
        } else if (slug === 'srms-cricket-academy') {
          resolvedName = storedName || 'SRMS CRICKET ACADEMY';
        } else if (slug === 'srms-cet-unnao') {
          resolvedName = storedName || 'SRMS CET, UNNAO';
        } else if (slug === 'srms-college-of-law') {
          resolvedName = storedName || 'SRMS COLLEGE OF LAW';
        } else {
          resolvedName = storedName || 'SRMS CET, BAREILLY';
        }
      } else if (storedName && storedName.trim()) {
        resolvedName = storedName;
      } else if (userBrandName && userBrandName.trim()) {
        resolvedName = userBrandName;
      } else if (storedFirmName && storedFirmName.trim()) {
        resolvedName = storedFirmName;
      } else if (slug) {
        resolvedName = slug.replace(/^tenant[_-]/, '').replace(/[-_]/g, ' ');
      } else {
        resolvedName = 'ACADEMIC ERP';
      }

      setCollegeDisplayName(resolvedName.toUpperCase());
    }

    // Dynamic College Logo resolution (from direct keys, tenant object, or institution presets)
    let logoUrl: string | null = null;
    const directLogo =
      localStorage.getItem('college_logo') ||
      localStorage.getItem('collegeLogo') ||
      localStorage.getItem('colg_logo') ||
      localStorage.getItem('logo_url') ||
      localStorage.getItem('tenant_logo');
    if (directLogo) {
      logoUrl = directLogo;
    } else {
      try {
        const rawColg = localStorage.getItem('college') || localStorage.getItem('selectedTenantData');
        if (rawColg) {
          const colgObj = JSON.parse(rawColg);
          if (colgObj.logo_url) logoUrl = colgObj.logo_url;
          else if (colgObj.theme_config?.logo_url) logoUrl = colgObj.theme_config.logo_url;
        }
      } catch {}
    }

    // Default MDIS institutional logo
    if (!logoUrl && (slug.startsWith('mdis') || slug.includes('mdis'))) {
      logoUrl = '/images/mdis-logo.png';
    }

    // Default SRMS institutional logo ONLY for actual SRMS institutions
    if (!logoUrl && (slug.startsWith('srms') || slug.includes('srms'))) {
      logoUrl = '/srms-logo.png';
    }

    setCollegeLogoUrl(logoUrl);

    if (role !== 'owner' && role !== 'superadmin') {
      let rawSlug =
        localStorage.getItem('tenantSlug') ||
        localStorage.getItem('selectedTenant') ||
        localStorage.getItem('institutionSlug') ||
        localStorage.getItem('tenant') ||
        '';

      try {
        const rawUser = localStorage.getItem('user');
        if (rawUser) {
          const u = JSON.parse(rawUser);
          if (u.tenantSlug) rawSlug = u.tenantSlug;
          else if (u.firm_slug) rawSlug = u.firm_slug;
          else if (u.firm_id) rawSlug = u.firm_id;
        }
      } catch {}

      if (!rawSlug) {
        const colgCd = localStorage.getItem('colg_cd');
        if (colgCd) rawSlug = colgCd;
      }

      const cleanSlug = rawSlug.toLowerCase().trim().replace(/^tenant_/, '').replace(/^tenant-/, '');
      let tenantSlug = cleanSlug;
      if (!tenantSlug || tenantSlug === '1' || tenantSlug === 'srms' || tenantSlug === 'srms-cet' || tenantSlug === 'cet') {
        tenantSlug = 'srms-cet-bareilly';
      } else if (tenantSlug === '2' || tenantSlug === 'srms-cetr' || tenantSlug === 'srms-cetr-bareilly') {
        tenantSlug = 'srms-cetr-bareilly';
      } else if (tenantSlug === '11' || tenantSlug === 'srms-ims' || tenantSlug === 'ims') {
        tenantSlug = 'srms-ims';
      } else if (tenantSlug === '3' || tenantSlug === 'srms-ibs' || tenantSlug === 'srms-ibs-lucknow') {
        tenantSlug = 'srms-ibs-lucknow';
      } else if (tenantSlug === '4' || tenantSlug === 'srms-law' || tenantSlug === 'srms-college-of-law') {
        tenantSlug = 'srms-college-of-law';
      } else if (tenantSlug === '5' || tenantSlug === 'srms-nursing' || tenantSlug === 'srms-nursing-college') {
        tenantSlug = 'srms-nursing-college';
      } else if (tenantSlug === '6' || tenantSlug === 'srms-iahs' || tenantSlug === 'srms-iahs-bareilly') {
        tenantSlug = 'srms-iahs-bareilly';
      }

      const nextSlug = cleanSlug || tenantSlug || '';
      setCurrentTenantSlug((prev) => (prev === nextSlug ? prev : nextSlug));

      const targetRole = (role || 'student').toUpperCase();
      const cacheKey = `${tenantSlug}:${targetRole}`;

      // 0. If already cached in memory or sessionStorage and fresh, use cache and skip network request
      let cached = sidebarPermissionsCache.get(cacheKey);
      if (!cached && typeof window !== 'undefined') {
        try {
          const stored = sessionStorage.getItem(`med_sidebar_perms_${cacheKey}`);
          if (stored) {
            const parsed = JSON.parse(stored);
            if (parsed && Array.isArray(parsed.keys) && Date.now() - parsed.timestamp < PERMS_CACHE_TTL_MS) {
              cached = parsed;
              sidebarPermissionsCache.set(cacheKey, parsed);
            }
          }
        } catch {}
      }
      if (cached && Date.now() - cached.timestamp < PERMS_CACHE_TTL_MS) {
        setEnabledKeys(cached.keys);
        return;
      }

      // Fetch enabled keys for this firm + role from PostgreSQL database
      const authToken = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
      fetch(`/api/firms/${tenantSlug}/role-permissions?role=${targetRole}&_t=${Date.now()}`, {
        cache: 'no-store',
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
      })
        .then(async (res) => {
          if (res.ok) {
            const json = await res.json();
            const list = Array.isArray(json.data) ? json.data : Array.isArray(json) ? json : [];
            const keySet = new Set<string>();

            list.forEach((item: any) => {
              if (item.is_enabled === false) return;
              const mk = typeof item === 'string' ? item : item.menu_key;
              if (mk) {
                const norm = mk.toLowerCase().trim().replace(/[\/\-\.]+/g, '_');
                keySet.add(mk);
                keySet.add(norm);

                // Handle bidirectional key aliases across versions
                if (norm === 'admin_attendance_biometric') keySet.add('admin_biometric');
                if (norm === 'admin_biometric') keySet.add('admin_attendance_biometric');
                if (norm === 'admin_assessment_marks') keySet.add('admin_marks');
                if (norm === 'admin_marks') keySet.add('admin_assessment_marks');
                if (norm === 'faculty_attendance_biometric') keySet.add('faculty_biometric');
                if (norm === 'faculty_biometric') keySet.add('faculty_attendance_biometric');
                if (norm === 'student_attendance_biometric') keySet.add('student_biometric');
                if (norm === 'student_biometric') keySet.add('student_attendance_biometric');
                if (norm === 'clerk_attendance_biometric') keySet.add('clerk_biometric');
                if (norm === 'clerk_biometric') keySet.add('clerk_attendance_biometric');
                if (norm === 'faculty_assessment_marks') keySet.add('faculty_marks');
                if (norm === 'student_assessment_marks') keySet.add('student_marks');
                if (norm === 'admin_incubation_cell') keySet.add('admin_incubation');
                if (norm === 'faculty_incubation_cell') keySet.add('faculty_incubation');
                if (norm === 'student_incubation') keySet.add('student_incubation_cell');
                if (norm === 'admin_notices_sent') keySet.add('admin_notices');
                if (norm === 'admin_notices') keySet.add('admin_notices_sent');
                if (norm === 'faculty_department_faculty') keySet.add('faculty_dept');
                if (norm === 'faculty_dept') keySet.add('faculty_department_faculty');
                if (norm === 'clerk_staff_master') keySet.add('clerk_staff');
                if (norm === 'clerk_student_master') keySet.add('clerk_student');
                if (norm === 'admin_subject_linker') {
                  keySet.add('clerk_subject_linker');
                  keySet.add('clerk_subject');
                  keySet.add('admin_subject');
                }
                if (norm === 'clerk_subject_linker') {
                  keySet.add('admin_subject_linker');
                  keySet.add('clerk_subject');
                  keySet.add('admin_subject');
                }
                if (norm === 'warden_mess_menu') keySet.add('warden_mess');
                if (norm === 'warden_mess') keySet.add('warden_mess_menu');
                if (norm === 'warden_student_master') keySet.add('warden_roster');
                if (norm === 'admin_repository') keySet.add('clerk_repository');
                if (norm === 'clerk_repository') keySet.add('admin_repository');
                if (norm === 'repository') {
                  keySet.add('admin_repository');
                  keySet.add('faculty_repository');
                  keySet.add('student_repository');
                  keySet.add('clerk_repository');
                }
              }

              // Include route_path matching variants
              const rp = typeof item === 'object' ? item.route_path : null;
              if (rp) {
                const rClean = rp.toLowerCase().trim();
                keySet.add(rClean);
                const rStripped = rClean.replace(/^\/dashboard\/?/, '').replace(/[\/\-\.]+/g, '_');
                keySet.add(rStripped);
                const rBare = rClean.replace(/^\//, '').replace(/[\/\-\.]+/g, '_');
                keySet.add(rBare);
              }
            });

            const keysArray = Array.from(keySet);
            sidebarPermissionsCache.set(cacheKey, { keys: keysArray, timestamp: Date.now() });
            try {
              sessionStorage.setItem(`med_sidebar_perms_${cacheKey}`, JSON.stringify({ keys: keysArray, timestamp: Date.now() }));
            } catch {}

            setEnabledKeys(keysArray);
          } else {
            setEnabledKeys((prev) => prev);
          }
        })
        .catch(() => {
          setEnabledKeys((prev) => prev);
        });
    }
  };

  useEffect(() => {
    loadPermissionsAndBranding();

    const handleStorage = () => {
      sidebarPermissionsCache.clear();
      if (typeof window !== 'undefined') {
        try {
          Object.keys(sessionStorage).forEach((k) => {
            if (k.startsWith('med_sidebar_perms_')) sessionStorage.removeItem(k);
          });
        } catch {}
      }
      loadPermissionsAndBranding();
    };
    const handleToggleMobile = () => {
      setIsMobileOpen((prev) => {
        const next = !prev;
        if (typeof document !== 'undefined') {
          if (next) {
            document.body.style.overflow = 'hidden';
          } else {
            document.body.style.overflow = '';
          }
        }
        window.dispatchEvent(new CustomEvent('mobileSidebarStateChange', { detail: { isOpen: next } }));
        return next;
      });
    };

    const handleCloseMobile = () => {
      setIsMobileOpen(false);
      if (typeof document !== 'undefined') {
        document.body.style.overflow = '';
      }
      window.dispatchEvent(new CustomEvent('mobileSidebarStateChange', { detail: { isOpen: false } }));
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener('tenantChange', handleStorage);
    window.addEventListener('permissionsUpdated', handleStorage);
    window.addEventListener('toggleMobileSidebar', handleToggleMobile);
    window.addEventListener('closeMobileSidebar', handleCloseMobile);

    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('tenantChange', handleStorage);
      window.removeEventListener('permissionsUpdated', handleStorage);
      window.removeEventListener('toggleMobileSidebar', handleToggleMobile);
      window.removeEventListener('closeMobileSidebar', handleCloseMobile);
      if (typeof document !== 'undefined') {
        document.body.style.overflow = '';
      }
    };
  }, [role]);

  // Auto-close mobile sidebar drawer when navigating to a new path
  useEffect(() => {
    setIsMobileOpen(false);
    if (typeof document !== 'undefined') {
      document.body.style.overflow = '';
    }
    window.dispatchEvent(new CustomEvent('mobileSidebarStateChange', { detail: { isOpen: false } }));
  }, [pathname]);

  const isAllowed = (menuKey: string, routePath?: string) => {
    // Owner and SuperAdmin always have access to full SaaS suite
    if (role === 'owner' || role === 'superadmin') return true;

    // HOD overview and unique HOD features are always permitted
    if (role === 'hod' && (
      menuKey === 'hod_overview' ||
      menuKey === 'hod_qp_approvals' ||
      menuKey === 'hod_timetable_approvals' ||
      menuKey === 'hod_question_bank' ||
      menuKey === 'hod_chat' ||
      routePath?.startsWith('/dashboard/hod')
    )) return true;

    // DQAC quality overview and approvals are always permitted
    if (role === 'dqac' && (
      menuKey === 'dqac_overview' ||
      menuKey === 'dqac_qp_approvals' ||
      menuKey === 'dqac_question_bank' ||
      menuKey === 'dqac_chat' ||
      routePath?.startsWith('/dashboard/dqac') ||
      routePath?.startsWith('/dashboard/hod')
    )) return true;

    // Faculty curriculum & subjects management (respects SuperAdmin firm rights when configured)
    if (role === 'faculty' && (
      menuKey === 'faculty_curriculum_subjects' ||
      menuKey === 'faculty_curriculum' ||
      menuKey === 'faculty_matrix_mapping' ||
      menuKey === 'faculty_obe' ||
      routePath === '/dashboard/faculty/curriculum-subjects' ||
      routePath === '/dashboard/faculty/matrix-mapping' ||
      routePath === '/dashboard/faculty/obe'
    )) {
      if (enabledKeys && enabledKeys.length > 0) {
        return enabledKeys.includes('faculty_curriculum_subjects') ||
               enabledKeys.includes('faculty_curriculum') ||
               enabledKeys.includes('faculty_matrix_mapping') ||
               enabledKeys.includes('faculty_obe') ||
               enabledKeys.includes('admin_matrix_mapping') ||
               enabledKeys.includes('admin_admin_master');
      }
      return true;
    }

    // While permissions are still loading (null), optimistically allow rendering so menus NEVER disappear/flicker
    if (enabledKeys === null) return true;

    // If permissions loaded and 0 modules are assigned by superadmin, allow none
    if (enabledKeys.length === 0) return false;

    // 1. Direct match on menuKey
    if (enabledKeys.includes(menuKey)) return true;

    // 2. Normalized menuKey match (all punctuation -> underscore)
    const norm = menuKey.toLowerCase().trim().replace(/[\/\-\.]+/g, '_');
    if (enabledKeys.includes(norm)) return true;

    // 3. Match against routePath
    if (routePath) {
      const rp = routePath.toLowerCase().trim();
      if (enabledKeys.includes(rp)) return true;

      const stripped = rp.replace(/^\/dashboard\/?/, '').replace(/[\/\-\.]+/g, '_');
      if (enabledKeys.includes(stripped)) return true;

      const strippedAll = rp.replace(/^\//, '').replace(/[\/\-\.]+/g, '_');
      if (enabledKeys.includes(strippedAll)) return true;
    }

    return false;
  };

  const isValidStaticRoute = (path?: string) => {
    if (!path || typeof path !== 'string') return false;
    if (path.includes('[') || path.includes(']') || path.includes(':')) return false;
    return true;
  };

  useEffect(() => {
    if (
      pathname?.startsWith('/dashboard/faculty/reports') ||
      pathname?.startsWith('/dashboard/admin/reports') ||
      pathname?.startsWith('/dashboard/hod/marks-report')
    ) {
      setMisReportsOpen(true);
    }
    if (pathname?.includes('/medical-logbook')) {
      setMedicalLogbookOpen(true);
    }
  }, [pathname]);

  const asideRef = useRef<HTMLElement | null>(null);

  // Track and persist sidebar scroll position across page transitions
  useEffect(() => {
    const aside = asideRef.current;
    if (!aside) return;
    const handleScroll = () => {
      persistedSidebarScrollTop = aside.scrollTop;
      try {
        sessionStorage.setItem('med_sidebar_scroll_top', String(aside.scrollTop));
      } catch {}
    };
    aside.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      aside.removeEventListener('scroll', handleScroll);
    };
  }, []);

  // Synchronously restore prior sidebar scroll position without re-scrolling or jumping on click
  useLayoutEffect(() => {
    const aside = asideRef.current;
    if (!aside) return;
    let targetTop = persistedSidebarScrollTop;
    if (!targetTop && typeof window !== 'undefined') {
      try {
        const storedTop = Number(sessionStorage.getItem('med_sidebar_scroll_top') || '0');
        if (Number.isFinite(storedTop) && storedTop > 0) {
          targetTop = storedTop;
          persistedSidebarScrollTop = storedTop;
        }
      } catch {}
    }
    if (targetTop > 0) {
      aside.scrollTop = targetTop;
    }

    // Only nudge scroll instantaneously if the active link is completely out of the visible viewport
    const activeLink = aside.querySelector('a.border-\\[\\#F36C21\\], a[data-active="true"]') as HTMLElement | null;
    if (activeLink) {
      const asideRect = aside.getBoundingClientRect();
      const linkRect = activeLink.getBoundingClientRect();
      if (linkRect.top < asideRect.top + 48 || linkRect.bottom > asideRect.bottom - 16) {
        activeLink.scrollIntoView({ block: 'nearest', behavior: 'auto' });
        persistedSidebarScrollTop = aside.scrollTop;
      }
    }
  }, [pathname, misReportsOpen, medicalLogbookOpen]);

  const isLinkActive = (href: string) => {
    const isRootTab = href === '/dashboard/faculty' || href === '/dashboard/student' || href === '/dashboard/admin' || href === '/dashboard/clerk' || href === '/dashboard/warden' || href === '/dashboard/owner' || href === '/dashboard/superadmin' || href === '/dashboard/dqac' || href === '/dashboard/hod';
    return isRootTab ? pathname === href : (pathname === href || (!!pathname && pathname.startsWith(href + '/')));
  };

  const getLinkClass = (href: string) => {
    const isActive = isLinkActive(href);
    return isActive
      ? 'flex items-center gap-2.5 px-3.5 py-2.5 rounded-r-xl font-bold text-[#F36C21] bg-[#F36C21]/10 border-l-4 border-[#F36C21] shadow-xs transition-all group min-h-[44px]'
      : 'flex items-center gap-2.5 px-3.5 py-2.5 rounded-r-xl font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border-l-4 border-transparent transition-all group min-h-[44px]';
  };

  const handleNavClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('a') || target.closest('button')) {
      setIsMobileOpen(false);
      if (typeof document !== 'undefined') {
        document.body.style.overflow = '';
      }
      window.dispatchEvent(new CustomEvent('mobileSidebarStateChange', { detail: { isOpen: false } }));
    }
  };

  return (
    <>
      {/* ─── MOBILE BACKDROP OVERLAY ───────────────────────────────────────── */}
      {isMobileOpen && (
        <div
          onClick={() => {
            setIsMobileOpen(false);
            if (typeof document !== 'undefined') {
              document.body.style.overflow = '';
            }
            window.dispatchEvent(new CustomEvent('mobileSidebarStateChange', { detail: { isOpen: false } }));
          }}
          className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-40 md:hidden transition-opacity duration-300 animate-fadeIn"
          aria-hidden="true"
        />
      )}

      {/* ─── DESKTOP OPEN SIDEBAR FLOATING ICON (WHEN COLLAPSED) ───────────── */}
      {isDesktopCollapsed && (
        <button
          type="button"
          onClick={() => toggleDesktopSidebar(false)}
          title="Open Sidebar"
          aria-label="Open sidebar"
          className="hidden md:flex fixed top-3.5 left-3 z-40 w-9 h-9 rounded-xl bg-white dark:bg-[#0B1120] border border-[#E5E8ED] dark:border-slate-700 shadow-lg text-[#2D2575] dark:text-white hover:bg-[#5B4BFF] hover:text-white hover:border-[#5B4BFF] items-center justify-center transition-all cursor-pointer"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.4" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h10" />
          </svg>
        </button>
      )}

      {/* ─── SIDEBAR COMPONENT (DESKTOP FIXED + MOBILE OFF-CANVAS DRAWER) ──── */}
      <aside 
        ref={asideRef}
        className={`
          fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] bg-white dark:bg-[#0B1120] text-[#11141A] dark:text-slate-100 p-4 h-screen overflow-y-auto flex flex-col justify-between shrink-0 transition-all duration-300 ease-in-out shadow-2xl border-r border-[#E5E8ED] dark:border-slate-800
          pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] pl-[calc(1rem+env(safe-area-inset-left))]
          md:translate-x-0 md:h-screen md:sticky md:top-0 md:self-start md:z-30 md:shadow-sm md:rounded-r-none md:shrink-0
          ${isDesktopCollapsed ? 'md:w-0 md:p-0 md:border-r-0 md:overflow-hidden md:opacity-0 md:pointer-events-none' : 'md:w-64 md:p-4 md:opacity-100'}
          ${isMobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
        `}
      >
        <div className="space-y-6">
          {/* Brand Header & Mobile Close Button */}
          <div className="flex items-center justify-between gap-3 px-2 pt-1 pb-3 border-b border-slate-200 dark:border-white/10 min-w-0">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              {collegeLogoUrl ? (
                <div className="w-9 h-9 shrink-0 rounded-xl bg-white p-1 shadow-sm border border-slate-200 dark:border-slate-800 flex items-center justify-center overflow-hidden">
                  <img
                    src={collegeLogoUrl}
                    alt={collegeDisplayName}
                    className="w-full h-full object-contain"
                    onError={() => setCollegeLogoUrl(null)}
                  />
                </div>
              ) : (
                <div className="w-9 h-9 shrink-0 rounded-xl bg-gradient-to-tr from-[#F36C21] via-orange-500 to-amber-500 flex items-center justify-center font-black text-white text-base shadow-md shadow-orange-500/20 border border-orange-400/30">
                  {collegeDisplayName ? collegeDisplayName.trim().charAt(0).toUpperCase() : 'N'}
                </div>
              )}
              <div className="min-w-0 flex-1 overflow-hidden">
                <h1 
                  className="font-black text-sm text-[#11141A] dark:text-white tracking-wide uppercase truncate block" 
                  title={collegeDisplayName}
                >
                  {collegeDisplayName}
                </h1>
                <p className="text-[10px] text-[#F36C21] font-extrabold uppercase tracking-wider truncate">
                  {role} space
                </p>
              </div>
            </div>

            {/* Desktop Collapse / Close Button */}
            <button
              type="button"
              onClick={() => toggleDesktopSidebar(true)}
              className="hidden md:flex p-1.5 rounded-lg bg-slate-100 dark:bg-white/10 hover:bg-[#5B4BFF] hover:text-white text-slate-600 dark:text-white/80 transition-all shrink-0 items-center justify-center cursor-pointer"
              title="Close Sidebar"
              aria-label="Close sidebar"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.4" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>

            {/* Mobile Close Button (×) */}
            <button
              type="button"
              onClick={() => {
                setIsMobileOpen(false);
                if (typeof document !== 'undefined') {
                  document.body.style.overflow = '';
                }
                window.dispatchEvent(new CustomEvent('mobileSidebarStateChange', { detail: { isOpen: false } }));
              }}
              className="md:hidden p-2 rounded-xl bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/20 text-slate-700 dark:text-white/80 transition-all shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
              aria-label="Close sidebar menu"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Navigation Menu */}
          <nav onClick={handleNavClick} className="space-y-2 text-xs font-medium pr-1">
          {role === 'owner' || role === 'superadmin' ? (
            <>
              <div className="px-2 py-1 text-[10px] font-black text-[#F36C21] uppercase tracking-wider">
                SaaS Control Center
              </div>

              <Link href="/dashboard/owner" data-active={isLinkActive('/dashboard/owner') ? 'true' : undefined} className={getLinkClass('/dashboard/owner')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
                <span>Owner Dashboard</span>
              </Link>

              <Link href="/dashboard/superadmin/firms/register" data-active={isLinkActive('/dashboard/superadmin/firms/register') ? 'true' : undefined} className={getLinkClass('/dashboard/superadmin/firms/register')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3m0 0v3m0-3h3m-3 0H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>⚡ Firm Register</span>
              </Link>

              <Link href="/dashboard/superadmin/firms" data-active={isLinkActive('/dashboard/superadmin/firms') ? 'true' : undefined} className={getLinkClass('/dashboard/superadmin/firms')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                </svg>
                <span>Firm Display List</span>
              </Link>

              <Link href="/dashboard/owner?tab=admins" data-active={isLinkActive('/dashboard/owner?tab=admins') ? 'true' : undefined} className={getLinkClass('/dashboard/owner?tab=admins')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
                </svg>
                <span>Make Firm Admin</span>
              </Link>

              <Link href="/dashboard/owner?tab=licenses" data-active={isLinkActive('/dashboard/owner?tab=licenses') ? 'true' : undefined} className={getLinkClass('/dashboard/owner?tab=licenses')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                </svg>
                <span>License Tracker</span>
              </Link>

              <Link href="/dashboard/owner?tab=rights" data-active={isLinkActive('/dashboard/owner?tab=rights') ? 'true' : undefined} className={getLinkClass('/dashboard/owner?tab=rights')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
                <span>Firm Module Rights</span>
              </Link>

              <Link href="/dashboard/superadmin/clean-data" data-active={isLinkActive('/dashboard/superadmin/clean-data') ? 'true' : undefined} className={getLinkClass('/dashboard/superadmin/clean-data')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-rose-500" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
                <span>🧹 Tenant Data Cleaner</span>
              </Link>

              <Link href="/dashboard/superadmin/db-sync" data-active={isLinkActive('/dashboard/superadmin/db-sync') ? 'true' : undefined} className={getLinkClass('/dashboard/superadmin/db-sync')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-emerald-500" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                <span>🔄 Local ↔ Live DB Sync</span>
              </Link>

              <Link href="/owner/theme-studio" data-active={isLinkActive('/owner/theme-studio') ? 'true' : undefined} className={getLinkClass('/owner/theme-studio')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7 21a4 4 0 01-4-4 4 4 0 014-4h4a4 4 0 014 4 4 4 0 01-4 4H7zm0 0v-4m0 4h10a4 4 0 004-4 4 4 0 00-4-4h-4m-6 4v-4m0 0V5a2 2 0 012-2h4a2 2 0 012 2v8" />
                </svg>
                <span>🎨 Enterprise Theme Studio</span>
              </Link>

              <Link href="/dashboard/owner?tab=theme" data-active={isLinkActive('/dashboard/owner?tab=theme') ? 'true' : undefined} className={getLinkClass('/dashboard/owner?tab=theme')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7 21a4 4 0 01-4-4 4 4 0 014-4h4a4 4 0 014 4 4 4 0 01-4 4H7zm0 0v-4m0 4h10a4 4 0 004-4 4 4 0 00-4-4h-4m-6 4v-4m0 0V5a2 2 0 012-2h4a2 2 0 012 2v8" />
                </svg>
                <span>Firm Theme Quick Edit</span>
              </Link>

              <Link href="/dashboard/owner?tab=security" data-active={isLinkActive('/dashboard/owner?tab=security') ? 'true' : undefined} className={getLinkClass('/dashboard/owner?tab=security')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
                <span>Owner Password</span>
              </Link>
            </>
          ) : enabledKeys === null ? (
            <div className="space-y-2 py-3 animate-pulse">
              <div className="h-10 bg-slate-100 dark:bg-slate-800/60 rounded-xl w-full" />
              <div className="h-10 bg-slate-100 dark:bg-slate-800/60 rounded-xl w-full" />
              <div className="h-10 bg-slate-100 dark:bg-slate-800/60 rounded-xl w-full" />
            </div>
          ) : enabledKeys.length === 0 ? (
            <div className="p-4 text-center bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 my-4 space-y-1.5">
              <div className="w-8 h-8 mx-auto rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-500 flex items-center justify-center text-sm font-black">
                !
              </div>
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">No Modules Assigned</p>
              <p className="text-[11px] text-[#6F7887] dark:text-slate-400">
                SuperAdmin has not granted any active modules for this role.
              </p>
            </div>
          ) : role === 'admin' ? (
            <>
              {isAllowed('admin_overview') && (
                <>
                  <Link href="/dashboard/admin" className={getLinkClass('/dashboard/admin')}>
                    <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                    </svg>
                    <span>College KPIs</span>
                  </Link>

                  <Link href="/dashboard/admin/compliance-report" data-active={isLinkActive('/dashboard/admin/compliance-report') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/compliance-report')}>
                    <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-emerald-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
                    </svg>
                    <span>Academic Compliance</span>
                  </Link>
                </>
              )}

              {isAllowed('admin_college_master') && (
                <Link href="/dashboard/admin/college-master" data-active={isLinkActive('/dashboard/admin/college-master') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/college-master')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                  </svg>
                  <span>Campus & Academic Setup</span>
                </Link>
              )}

              {isAllowed('admin_admin_master') && (
                <Link href="/dashboard/admin/admin-master" data-active={isLinkActive('/dashboard/admin/admin-master') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/admin-master')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                  <span>Curriculum & Subjects</span>
                </Link>
              )}

              {(isAllowed('admin_matrix_mapping') || isAllowed('admin_admin_master')) && (
                <Link href="/dashboard/admin/matrix-mapping" data-active={isLinkActive('/dashboard/admin/matrix-mapping') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/matrix-mapping')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
                  </svg>
                  <span>Matrix Mapping</span>
                </Link>
              )}

              {(isAllowed('admin_obe', '/dashboard/admin/obe-attainment') || isAllowed('admin_matrix_mapping') || isAllowed('admin_admin_master')) && (
                <Link href="/dashboard/admin/obe-attainment" data-active={isLinkActive('/dashboard/admin/obe-attainment') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/obe-attainment')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span>OBE Attainment & Analytics</span>
                </Link>
              )}

              {isAllowed('admin_student_master') && (
                <Link href="/dashboard/admin/student-master" data-active={isLinkActive('/dashboard/admin/student-master') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/student-master')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l9-5-9-5-9 5 9 5z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14v7" />
                  </svg>
                  <span>Student Directory</span>
                </Link>
              )}

              {isAllowed('admin_staff_master') && (
                <Link href="/dashboard/admin/staff-master" data-active={isLinkActive('/dashboard/admin/staff-master') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/staff-master')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                  <span>Faculty & Staff Directory</span>
                </Link>
              )}

              {isAllowed('admin_staff_admin') && (
                <Link href="/dashboard/admin/staff-admin" data-active={isLinkActive('/dashboard/admin/staff-admin') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/staff-admin')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
                  </svg>
                  <span>Make Staff as Admin</span>
                </Link>
              )}

              {(isAllowed('admin_hod_linker', '/dashboard/admin/hod-linker') || isAllowed('admin_staff_admin') || isAllowed('admin_staff_master') || isAllowed('admin_subject_linker')) && (
                <Link href="/dashboard/admin/hod-linker" data-active={isLinkActive('/dashboard/admin/hod-linker') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/hod-linker')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-indigo-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z" />
                  </svg>
                  <span>HOD Course & Branch Linker</span>
                </Link>
              )}

              {isAllowed('admin_subject_linker') && (
                <Link href="/dashboard/admin/subject-linker" data-active={isLinkActive('/dashboard/admin/subject-linker') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/subject-linker')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                  </svg>
                  <span>Course & Subject Linker</span>
                </Link>
              )}

              {(isAllowed('admin_subject_merge') || isAllowed('admin_admin_master')) && (
                <Link href="/dashboard/admin/admin-master?tab=subject-merge" data-active={isLinkActive('/dashboard/admin/admin-master?tab=subject-merge') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/admin-master?tab=subject-merge')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-orange-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                  </svg>
                  <span>Subject Merge Master</span>
                </Link>
              )}

              {isAllowed('admin_timetable_design', '/dashboard/admin/timetable-design') && (
                <Link href="/dashboard/admin/timetable-design" data-active={isLinkActive('/dashboard/admin/timetable-design') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/timetable-design')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span>Design Timetable</span>
                </Link>
              )}

              {isAllowed('admin_medical_timetable', '/dashboard/admin/medical-timetable') && (
                <Link href="/dashboard/admin/medical-timetable" data-active={isLinkActive('/dashboard/admin/medical-timetable') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/medical-timetable')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span>Medical Timetable</span>
                </Link>
              )}

              {isAllowed('admin_attendance_master') && (
                <Link href="/dashboard/admin/attendance-master" data-active={isLinkActive('/dashboard/admin/attendance-master') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/attendance-master')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                  </svg>
                  <span>Attendance Portal Sync</span>
                </Link>
              )}

              {isAllowed('admin_attendance_mark', '/dashboard/admin/attendance-mark') && (
                <Link href="/dashboard/admin/attendance-mark" data-active={isLinkActive('/dashboard/admin/attendance-mark') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/attendance-mark')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-[#5B4BFF]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                  <span>Attendance Mark</span>
                </Link>
              )}

              {(isAllowed('admin_attendance_biometric', '/dashboard/admin/attendance-biometric') || isAllowed('admin_biometric', '/dashboard/admin/attendance-biometric')) && (
                <Link href="/dashboard/admin/attendance-biometric" data-active={isLinkActive('/dashboard/admin/attendance-biometric') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/attendance-biometric')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  <span>Attendance — Bio-Metric/CCTV</span>
                </Link>
              )}

              {isAllowed('admin_assessment') && (
                <Link href="/dashboard/admin/assessment" data-active={isLinkActive('/dashboard/admin/assessment') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/assessment')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                  <span>Assessment & Q-Bank</span>
                </Link>
              )}

              {(isAllowed('admin_marks', '/dashboard/admin/assessment-marks') || isAllowed('admin_assessment_marks') || isAllowed('admin_assessment')) && (
                <Link href="/dashboard/admin/assessment-marks" data-active={isLinkActive('/dashboard/admin/assessment-marks') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/assessment-marks')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                  </svg>
                  <span>Gradebook & Scores</span>
                </Link>
              )}

              {isAllowed('admin_medical_logbook') &&
                (
                  isAllowed('admin_medical_logbook_data_directory') ||
                  isAllowed('admin_medical_logbook_ug_logbook') ||
                  isAllowed('admin_medical_logbook_pg_logbook')
                ) && (
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setMedicalLogbookOpen(!medicalLogbookOpen)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-r-xl font-bold transition-all group ${
                      pathname?.includes('/medical-logbook')
                        ? 'text-[#F36C21] bg-[#F36C21]/10 border-l-4 border-[#F36C21] shadow-xs'
                        : 'text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border-l-4 border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-[#5B4BFF]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                      </svg>
                      <span>Medical Logbook</span>
                    </div>
                    <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-[#11141A] dark:text-white font-black flex items-center justify-center text-xs">
                      {medicalLogbookOpen ? '−' : '+'}
                    </span>
                  </button>

                  {medicalLogbookOpen && (
                    <div className="pl-6 pr-1 space-y-1 pt-1 border-l-2 border-slate-200 dark:border-slate-800 ml-3">
                      {isAllowed('admin_medical_logbook_data_directory') && (
                        <Link
                          href="/dashboard/admin/medical-logbook/data-directory"
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname?.includes('/medical-logbook/data-directory')
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#5B4BFF]"></span>
                          <span>1. Data Directory</span>
                        </Link>
                      )}

                      {isAllowed('admin_medical_logbook_ug_logbook') && (
                        <Link
                          href="/dashboard/admin/medical-logbook/ug-logbook"
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname?.includes('/medical-logbook/ug-logbook')
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#00C48C]"></span>
                          <span>2. UG LogBook</span>
                        </Link>
                      )}

                      {isAllowed('admin_medical_logbook_pg_logbook') && (
                        <Link
                          href="/dashboard/admin/medical-logbook/pg-logbook"
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname?.includes('/medical-logbook/pg-logbook')
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#F36C21]"></span>
                          <span>3. PG LogBook</span>
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              )}

              {(isAllowed('admin_placement', '/dashboard/admin/placement') || isAllowed('placement') || isAllowed('placement_drive')) && (
                <Link href="/dashboard/admin/placement" data-active={isLinkActive('/dashboard/admin/placement') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/placement')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                  <span>Placement Drive 💼</span>
                </Link>
              )}

              {isAllowed('admin_internships') && (
                <Link href="/dashboard/admin/internships" data-active={isLinkActive('/dashboard/admin/internships') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/internships')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l9-5-9-5-9 5 9 5z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
                  </svg>
                  <span>Internships & Certs</span>
                </Link>
              )}

              {(isAllowed('admin_repository', '/dashboard/admin/repository') || isAllowed('repository') || isAllowed('admin_academic_repository')) && (
                <Link href="/dashboard/admin/repository" data-active={isLinkActive('/dashboard/admin/repository') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/repository')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-indigo-300" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                  </svg>
                  <span>Academic Repository 📂</span>
                </Link>
              )}

              {(isAllowed('admin_incubation', '/dashboard/admin/incubation-cell') || isAllowed('incubation_cell') || isAllowed('admin_incubation_cell') || isAllowed('incubation')) && (
                <Link href="/dashboard/admin/incubation-cell" data-active={isLinkActive('/dashboard/admin/incubation-cell') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/incubation-cell')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-purple-300" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  <span>Incubation Cell 🚀</span>
                </Link>
              )}

              {isAllowed('admin_notices') && (
                <Link href="/dashboard/admin/notices/sent" data-active={isLinkActive('/dashboard/admin/notices') || isLinkActive('/dashboard/admin/notices/sent') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/notices')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
                  </svg>
                  <span>Notices & Circulars</span>
                </Link>
              )}

              {isAllowed('admin_library') && (
                <Link href="/dashboard/admin/library" data-active={isLinkActive('/dashboard/admin/library') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/library')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                  <span>Digital Library</span>
                </Link>
              )}

              {isAllowed('admin_chat') && (
                <Link href="/dashboard/admin/chat" data-active={isLinkActive('/dashboard/admin/chat') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/chat')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                  </svg>
                  <span>Batch & Dept Chat</span>
                </Link>
              )}

              {(isAllowed('admin_reports', '/dashboard/admin/reports') || 
                isAllowed('admin_reports_attendance', '/dashboard/admin/reports/attendance') || 
                isAllowed('admin_attendance_reports', '/dashboard/admin/attendance-reports') || 
                isAllowed('admin_reports_theory_result', '/dashboard/admin/reports/theory-result') ||
                isAllowed('admin_reports_logbook', '/dashboard/admin/reports/logbook') ||
                isAllowed('admin_reports_marks', '/dashboard/admin/reports/marks-report') ||
                isAllowed('admin_assessment_marks', '/dashboard/admin/assessment-marks') ||
                isAllowed('admin_logbook', '/dashboard/admin/reports/logbook')) && (
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setMisReportsOpen(!misReportsOpen)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-r-xl font-bold transition-all group ${
                      pathname?.startsWith('/dashboard/admin/reports') || pathname === '/dashboard/admin/attendance-reports'
                        ? 'text-[#F36C21] bg-[#F36C21]/10 border-l-4 border-[#F36C21] shadow-xs'
                        : 'text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border-l-4 border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                      <span>MIS Reports</span>
                    </div>
                    <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-[#11141A] dark:text-white font-black flex items-center justify-center text-xs">
                      {misReportsOpen ? '−' : '+'}
                    </span>
                  </button>

                  {misReportsOpen && (
                    <div className="pl-6 pr-1 space-y-1 pt-1 border-l-2 border-slate-200 dark:border-slate-800 ml-3">
                      {(isAllowed('admin_reports_attendance', '/dashboard/admin/reports/attendance') || isAllowed('admin_attendance_reports', '/dashboard/admin/attendance-reports')) && (
                        <Link
                          href="/dashboard/admin/attendance-reports"
                          data-active={isLinkActive('/dashboard/admin/attendance-reports') || isLinkActive('/dashboard/admin/reports/attendance') ? 'true' : undefined}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname === '/dashboard/admin/reports' || pathname === '/dashboard/admin/reports/attendance' || pathname === '/dashboard/admin/attendance-reports'
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#F36C21]"></span>
                          <span>1. Attendance Report</span>
                        </Link>
                      )}

                      {isAllowed('admin_reports_theory_result', '/dashboard/admin/reports/theory-result') && (
                        <Link
                          href="/dashboard/admin/reports/theory-result"
                          data-active={isLinkActive('/dashboard/admin/reports/theory-result') ? 'true' : undefined}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname === '/dashboard/admin/reports/theory-result' || pathname === '/dashboard/admin/reports/theory'
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#FFB020]"></span>
                          <span>2. Theory Result</span>
                        </Link>
                      )}

                      {(isAllowed('admin_reports_logbook', '/dashboard/admin/reports/logbook') || isAllowed('admin_logbook', '/dashboard/admin/reports/logbook')) && (
                        <Link
                          href="/dashboard/admin/reports/logbook"
                          data-active={isLinkActive('/dashboard/admin/reports/logbook') ? 'true' : undefined}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname === '/dashboard/admin/reports/logbook'
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#0E9F6E]"></span>
                          <span>3. Academic Portfolio & Merit</span>
                        </Link>
                      )}

                      {(isAllowed('admin_reports_marks', '/dashboard/admin/reports/marks-report') || isAllowed('admin_reports', '/dashboard/admin/reports') || isAllowed('admin_assessment_marks', '/dashboard/admin/assessment-marks')) && (
                        <Link
                          href="/dashboard/admin/reports/marks-report"
                          data-active={isLinkActive('/dashboard/admin/reports/marks-report') ? 'true' : undefined}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname === '/dashboard/admin/reports/marks-report'
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#5B4BFF]"></span>
                          <span>4. Exam Marks Report (UT/MID)</span>
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : role === 'faculty' ? (
            <>
              {isAllowed('faculty_overview') && (
                <Link href="/dashboard/faculty" className={getLinkClass('/dashboard/faculty')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                  </svg>
                  <span>Teaching Dashboard</span>
                </Link>
              )}

              {isAllowed('faculty_profile') && (
                <Link href="/dashboard/faculty/profile" className={getLinkClass('/dashboard/faculty/profile')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                  </svg>
                  <span>Faculty Profile</span>
                </Link>
              )}

              {isAllowed('faculty_students') && (
                <Link href="/dashboard/faculty/students" className={getLinkClass('/dashboard/faculty/students')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l9-5-9-5-9 5 9 5z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
                  </svg>
                  <span>Student Info</span>
                </Link>
              )}

              {isAllowed('faculty_dept') && (
                <Link href="/dashboard/faculty/department-faculty" className={getLinkClass('/dashboard/faculty/department-faculty')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                  <span>Department Faculty</span>
                </Link>
              )}

              {isAllowed('faculty_schedule', '/dashboard/faculty/schedule') && (
                <Link href="/dashboard/faculty/schedule" className={getLinkClass('/dashboard/faculty/schedule')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span>Schedule</span>
                </Link>
              )}

              {isAllowed('faculty_schedule', '/dashboard/faculty/schedule-planner') && (
                <Link href="/dashboard/faculty/schedule-planner" className={getLinkClass('/dashboard/faculty/schedule-planner')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                  </svg>
                  <span>Schedule Planner</span>
                </Link>
              )}

              {(isAllowed('faculty_curriculum_subjects', '/dashboard/faculty/curriculum-subjects') || isAllowed('faculty_curriculum') || isAllowed('admin_admin_master')) && (
                <Link href="/dashboard/faculty/curriculum-subjects" data-active={isLinkActive('/dashboard/faculty/curriculum-subjects') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/curriculum-subjects')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                  <span>Curriculum & Subjects</span>
                </Link>
              )}

              {(isAllowed('faculty_matrix_mapping', '/dashboard/faculty/matrix-mapping') || isAllowed('faculty_curriculum_subjects') || isAllowed('admin_admin_master')) && (
                <Link href="/dashboard/faculty/matrix-mapping" data-active={isLinkActive('/dashboard/faculty/matrix-mapping') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/matrix-mapping')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
                  </svg>
                  <span>Matrix Mapping</span>
                </Link>
              )}

              {(isAllowed('faculty_obe', '/dashboard/faculty/obe') || isAllowed('faculty_matrix_mapping') || isAllowed('faculty_curriculum_subjects') || isAllowed('admin_admin_master')) && (
                <Link href="/dashboard/faculty/obe" data-active={isLinkActive('/dashboard/faculty/obe') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/obe')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span>OBE Attainment & Target</span>
                </Link>
              )}


              {isAllowed('faculty_medical_schedule', '/dashboard/faculty/medical-schedule') && (
                <Link href="/dashboard/faculty/medical-schedule" className={getLinkClass('/dashboard/faculty/medical-schedule')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span>Medical Schedule</span>
                </Link>
              )}

              {isAllowed('faculty_attendance') && (
                <Link href="/dashboard/faculty/attendance" className={getLinkClass('/dashboard/faculty/attendance')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                  </svg>
                  <span>Attendance Portal Sync</span>
                </Link>
              )}

              {isAllowed('faculty_attendance_mark', '/dashboard/faculty/attendance-mark') && (
                <Link href="/dashboard/faculty/attendance-mark" data-active={isLinkActive('/dashboard/faculty/attendance-mark') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/attendance-mark')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-[#5B4BFF]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                  <span>Attendance Mark</span>
                </Link>
              )}

              {(isAllowed('faculty_attendance_biometric', '/dashboard/faculty/attendance-biometric') || isAllowed('faculty_biometric', '/dashboard/faculty/attendance-biometric')) && (
                <Link href="/dashboard/faculty/attendance-biometric" className={getLinkClass('/dashboard/faculty/attendance-biometric')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  <span>Attendance — Bio-Metric/CCTV</span>
                </Link>
              )}

              {isAllowed('faculty_assessment') && (
                <Link href="/dashboard/faculty/assessment" className={getLinkClass('/dashboard/faculty/assessment')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                  <span>Assessment & Q-Bank</span>
                </Link>
              )}

              {(isAllowed('faculty_marks', '/dashboard/faculty/marks') || isAllowed('faculty_assessment_marks', '/dashboard/faculty/marks')) && (
                <Link href="/dashboard/faculty/marks" data-active={isLinkActive('/dashboard/faculty/marks') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/marks')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                  </svg>
                  <span>Marks Entry &amp; Grading</span>
                </Link>
              )}

              {(isAllowed('faculty_logbook', '/dashboard/faculty/logbook') || isAllowed('faculty_reports_logbook', '/dashboard/faculty/reports/logbook')) && (
                <Link href="/dashboard/faculty/logbook" data-active={isLinkActive('/dashboard/faculty/logbook') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/logbook')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-[#F36C21]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                  <span>Academic Portfolio Entry &amp; Evaluation</span>
                </Link>
              )}

              {isAllowed('faculty_medical_logbook') &&
                (
                  isAllowed('faculty_medical_logbook_data_directory') ||
                  isAllowed('faculty_medical_logbook_ug_logbook') ||
                  isAllowed('faculty_medical_logbook_pg_logbook')
                ) && (
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setMedicalLogbookOpen(!medicalLogbookOpen)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-r-xl font-bold transition-all group ${
                      pathname?.includes('/medical-logbook')
                        ? 'text-[#F36C21] bg-[#F36C21]/10 border-l-4 border-[#F36C21] shadow-xs'
                        : 'text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border-l-4 border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-[#5B4BFF]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                      </svg>
                      <span>Medical Logbook</span>
                    </div>
                    <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-[#11141A] dark:text-white font-black flex items-center justify-center text-xs">
                      {medicalLogbookOpen ? '−' : '+'}
                    </span>
                  </button>

                  {medicalLogbookOpen && (
                    <div className="pl-6 pr-1 space-y-1 pt-1 border-l-2 border-slate-200 dark:border-slate-800 ml-3">
                      {isAllowed('faculty_medical_logbook_data_directory') && (
                        <Link
                          href="/dashboard/faculty/medical-logbook/data-directory"
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname?.includes('/medical-logbook/data-directory')
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#5B4BFF]"></span>
                          <span>1. Data Directory</span>
                        </Link>
                      )}

                      {isAllowed('faculty_medical_logbook_ug_logbook') && (
                        <Link
                          href="/dashboard/faculty/medical-logbook/ug-logbook"
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname?.includes('/medical-logbook/ug-logbook')
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#00C48C]"></span>
                          <span>2. UG LogBook</span>
                        </Link>
                      )}

                      {isAllowed('faculty_medical_logbook_pg_logbook') && (
                        <Link
                          href="/dashboard/faculty/medical-logbook/pg-logbook"
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname?.includes('/medical-logbook/pg-logbook')
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#F36C21]"></span>
                          <span>3. PG LogBook</span>
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              )}

              {isAllowed('faculty_lessons') && (
                <Link href="/dashboard/faculty/lessons" className={getLinkClass('/dashboard/faculty/lessons')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                  <span>Lesson Uploads</span>
                </Link>
              )}

              {isAllowed('faculty_placement') && (
                <Link href="/dashboard/faculty/placement" data-active={isLinkActive('/dashboard/faculty/placement') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/placement')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                  <span>Placement Drive</span>
                </Link>
              )}

              {isAllowed('faculty_internships') && (
                <Link href="/dashboard/faculty/internships" data-active={isLinkActive('/dashboard/faculty/internships') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/internships')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l9-5-9-5-9 5 9 5z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
                  </svg>
                  <span>Internships & Certs</span>
                </Link>
              )}

              {(isAllowed('faculty_repository', '/dashboard/faculty/repository') || isAllowed('repository')) && (
                <Link href="/dashboard/faculty/repository" data-active={isLinkActive('/dashboard/faculty/repository') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/repository')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-indigo-300" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M10 13l2 2 4-4" />
                  </svg>
                  <span>Project Score & Repo</span>
                </Link>
              )}

              {(isAllowed('faculty_incubation', '/dashboard/faculty/incubation-cell') || isAllowed('incubation_cell') || isAllowed('faculty_incubation_cell') || isAllowed('incubation')) && (
                <Link href="/dashboard/faculty/incubation-cell" className={getLinkClass('/dashboard/faculty/incubation-cell')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-purple-300" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  <span className="font-bold text-purple-200">Incubation Cell 🚀</span>
                </Link>
              )}

              {isAllowed('faculty_notices') && (
                <Link href="/dashboard/faculty/notices" data-active={isLinkActive('/dashboard/faculty/notices') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/notices')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
                  </svg>
                  <span>Notices & Circulars</span>
                </Link>
              )}

              {isAllowed('faculty_library') && (
                <Link href="/dashboard/faculty/library" data-active={isLinkActive('/dashboard/faculty/library') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/library')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                  <span>Digital Library</span>
                </Link>
              )}

              {isAllowed('faculty_chat') && (
                <Link href="/dashboard/faculty/chat" data-active={isLinkActive('/dashboard/faculty/chat') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/chat')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                  </svg>
                  <span>Batch & Dept Chat</span>
                </Link>
              )}

              {/* Expandable MIS Reports Accordion */}
              {(isAllowed('faculty_reports', '/dashboard/faculty/reports') || 
                isAllowed('faculty_reports_attendance', '/dashboard/faculty/reports/attendance') || 
                isAllowed('faculty_reports_theory_result', '/dashboard/faculty/reports/theory-result') ||
                isAllowed('faculty_reports_marks', '/dashboard/faculty/reports/marks-report') ||
                isAllowed('faculty_marks', '/dashboard/faculty/marks') ||
                isAllowed('faculty_reports_logbook', '/dashboard/faculty/reports/logbook')) && (
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setMisReportsOpen(!misReportsOpen)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-r-xl font-bold transition-all group ${
                      pathname?.startsWith('/dashboard/faculty/reports')
                        ? 'text-[#F36C21] bg-[#F36C21]/10 border-l-4 border-[#F36C21] shadow-xs'
                        : 'text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border-l-4 border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                      <span>MIS Reports</span>
                    </div>
                    <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-[#11141A] dark:text-white font-black flex items-center justify-center text-xs">
                      {misReportsOpen ? '−' : '+'}
                    </span>
                  </button>

                  {misReportsOpen && (
                    <div className="pl-6 pr-1 space-y-1 pt-1 border-l-2 border-slate-200 dark:border-slate-800 ml-3">
                      {isAllowed('faculty_reports_attendance', '/dashboard/faculty/reports/attendance') && (
                        <Link
                          href="/dashboard/faculty/reports"
                          data-active={isLinkActive('/dashboard/faculty/reports') ? 'true' : undefined}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname === '/dashboard/faculty/reports' || pathname === '/dashboard/faculty/reports/attendance'
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#F36C21]"></span>
                          <span>1. Attendance Report</span>
                        </Link>
                      )}

                      {isAllowed('faculty_reports_theory_result', '/dashboard/faculty/reports/theory-result') && (
                        <Link
                          href="/dashboard/faculty/reports/theory-result"
                          data-active={isLinkActive('/dashboard/faculty/reports/theory-result') ? 'true' : undefined}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname === '/dashboard/faculty/reports/theory-result' || pathname === '/dashboard/faculty/reports/theory'
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#FFB020]"></span>
                          <span>2. Theory Result</span>
                        </Link>
                      )}

                      {isAllowed('faculty_reports_logbook', '/dashboard/faculty/reports/logbook') && (
                        <Link
                          href="/dashboard/faculty/reports/logbook"
                          data-active={isLinkActive('/dashboard/faculty/reports/logbook') ? 'true' : undefined}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname === '/dashboard/faculty/reports/logbook'
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#0E9F6E]"></span>
                          <span>3. Academic Portfolio</span>
                        </Link>
                      )}

                      {(isAllowed('faculty_reports_marks', '/dashboard/faculty/reports/marks-report') || isAllowed('faculty_reports', '/dashboard/faculty/reports') || isAllowed('faculty_marks', '/dashboard/faculty/marks')) && (
                        <Link
                          href="/dashboard/faculty/reports/marks-report"
                          data-active={isLinkActive('/dashboard/faculty/reports/marks-report') ? 'true' : undefined}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname === '/dashboard/faculty/reports/marks-report'
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#5B4BFF]"></span>
                          <span>4. Exam Marks Report (UT/MID)</span>
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : role === 'dqac' ? (
            <>
              {/* ─── DQAC Quality Assurance Cell ─────────────────────── */}
              <div className="px-2 py-1 text-[10px] font-black text-[#5B4BFF] uppercase tracking-wider">
                Quality Assurance Cell
              </div>

              <Link href="/dashboard/dqac" data-active={isLinkActive('/dashboard/dqac') ? 'true' : undefined} className={getLinkClass('/dashboard/dqac')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-indigo-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
                <span>DQAC Overview</span>
              </Link>

              <Link href="/dashboard/dqac/qp-approvals" data-active={isLinkActive('/dashboard/dqac/qp-approvals') ? 'true' : undefined} className={getLinkClass('/dashboard/dqac/qp-approvals')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-[#F36C21]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                </svg>
                <span>QP Quality Approvals</span>
              </Link>

              <Link href="/dashboard/hod/question-bank" data-active={isLinkActive('/dashboard/hod/question-bank') ? 'true' : undefined} className={getLinkClass('/dashboard/hod/question-bank')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-emerald-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <span>Q-Bank & Bloom's Review</span>
              </Link>

              <Link href="/dashboard/faculty/curriculum-subjects" data-active={isLinkActive('/dashboard/faculty/curriculum-subjects') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/curriculum-subjects')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                <span>Curriculum & COs</span>
              </Link>

              <Link href="/dashboard/faculty/matrix-mapping" data-active={isLinkActive('/dashboard/faculty/matrix-mapping') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/matrix-mapping')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
                </svg>
                <span>CO-PO Matrix Mapping</span>
              </Link>

              <Link href="/dashboard/admin/obe-attainment" data-active={isLinkActive('/dashboard/admin/obe-attainment') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/obe-attainment')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-emerald-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>OBE Attainment & Gap Analysis</span>
              </Link>

              <Link href="/dashboard/faculty/department-faculty" data-active={isLinkActive('/dashboard/faculty/department-faculty') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/department-faculty')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                </svg>
                <span>Department Faculty</span>
              </Link>

              <Link href="/dashboard/hod/chat" data-active={isLinkActive('/dashboard/hod/chat') ? 'true' : undefined} className={getLinkClass('/dashboard/hod/chat')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                </svg>
                <span>Dept Academic Chat</span>
              </Link>
            </>
          ) : role === 'hod' ? (
            <>
              {/* ─── HOD Primary Administration ──────────────────────── */}
              <Link href="/dashboard/hod" data-active={isLinkActive('/dashboard/hod') ? 'true' : undefined} className={getLinkClass('/dashboard/hod')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-orange-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                </svg>
                <span>HOD Overview</span>
              </Link>

              <Link href="/dashboard/hod/compliance-report" data-active={isLinkActive('/dashboard/hod/compliance-report') ? 'true' : undefined} className={getLinkClass('/dashboard/hod/compliance-report')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-emerald-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
                </svg>
                <span>Academic Compliance</span>
              </Link>

              <Link href="/dashboard/hod/qp-approvals" data-active={isLinkActive('/dashboard/hod/qp-approvals') ? 'true' : undefined} className={getLinkClass('/dashboard/hod/qp-approvals')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-orange-500" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                </svg>
                <span>QP Approvals (Verify/Publish)</span>
              </Link>

              <Link href="/dashboard/hod/timetable-approvals" data-active={isLinkActive('/dashboard/hod/timetable-approvals') ? 'true' : undefined} className={getLinkClass('/dashboard/hod/timetable-approvals')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-violet-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
                <span>Timetable Approvals</span>
              </Link>

              <Link href="/dashboard/hod/question-bank" data-active={isLinkActive('/dashboard/hod/question-bank') ? 'true' : undefined} className={getLinkClass('/dashboard/hod/question-bank')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-indigo-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <span>Question Bank & Topics</span>
              </Link>

              <Link href="/dashboard/faculty/curriculum-subjects" data-active={isLinkActive('/dashboard/faculty/curriculum-subjects') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/curriculum-subjects')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                <span>Curriculum & Subjects</span>
              </Link>

              <Link href="/dashboard/faculty/matrix-mapping" data-active={isLinkActive('/dashboard/faculty/matrix-mapping') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/matrix-mapping')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
                </svg>
                <span>Matrix Mapping</span>
              </Link>

              <Link href="/dashboard/admin/obe-attainment" data-active={isLinkActive('/dashboard/admin/obe-attainment') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/obe-attainment')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-emerald-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>OBE Attainment & Gap Analysis</span>
              </Link>

              {/* ─── Faculty Features (Governed by SuperAdmin Permissions for HOD) ───────────── */}
              {isAllowed('faculty_profile', '/dashboard/faculty/profile') && (
                <Link href="/dashboard/faculty/profile" data-active={isLinkActive('/dashboard/faculty/profile') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/profile')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                  </svg>
                  <span>Faculty Profile</span>
                </Link>
              )}

              {isAllowed('faculty_students', '/dashboard/faculty/students') && (
                <Link href="/dashboard/faculty/students" data-active={isLinkActive('/dashboard/faculty/students') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/students')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l9-5-9-5-9 5 9 5z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
                  </svg>
                  <span>Student Info</span>
                </Link>
              )}

              {(isAllowed('faculty_department_faculty', '/dashboard/faculty/department-faculty') || isAllowed('faculty_dept', '/dashboard/faculty/department-faculty')) && (
                <Link href="/dashboard/faculty/department-faculty" data-active={isLinkActive('/dashboard/faculty/department-faculty') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/department-faculty')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                  <span>Department Faculty</span>
                </Link>
              )}

              {(isAllowed('faculty_schedule', '/dashboard/faculty/schedule') || isAllowed('hod_faculty_schedule', '/dashboard/faculty/schedule')) && (
                <Link href="/dashboard/faculty/schedule" data-active={isLinkActive('/dashboard/faculty/schedule') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/schedule')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span>Schedule</span>
                </Link>
              )}

              {isAllowed('faculty_schedule_planner', '/dashboard/faculty/schedule-planner') && (
                <Link href="/dashboard/faculty/schedule-planner" data-active={isLinkActive('/dashboard/faculty/schedule-planner') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/schedule-planner')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                  </svg>
                  <span>Schedule Planner</span>
                </Link>
              )}

              {isMedicalModule && isAllowed('faculty_medical_schedule', '/dashboard/faculty/medical-schedule') && (
                <Link href="/dashboard/faculty/medical-schedule" data-active={isLinkActive('/dashboard/faculty/medical-schedule') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/medical-schedule')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span>Medical Schedule</span>
                </Link>
              )}

              {(isAllowed('faculty_attendance', '/dashboard/faculty/attendance') || isAllowed('hod_faculty_attendance', '/dashboard/faculty/attendance')) && (
                <Link href="/dashboard/faculty/attendance" data-active={isLinkActive('/dashboard/faculty/attendance') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/attendance')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                  </svg>
                  <span>Attendance Portal Sync</span>
                </Link>
              )}

              {isAllowed('faculty_attendance_mark', '/dashboard/faculty/attendance-mark') && (
                <Link href="/dashboard/faculty/attendance-mark" data-active={isLinkActive('/dashboard/faculty/attendance-mark') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/attendance-mark')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-[#5B4BFF]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                  <span>Attendance Mark</span>
                </Link>
              )}

              {(isAllowed('faculty_attendance_biometric', '/dashboard/faculty/attendance-biometric') || isAllowed('faculty_biometric', '/dashboard/faculty/attendance-biometric')) && (
                <Link href="/dashboard/faculty/attendance-biometric" data-active={isLinkActive('/dashboard/faculty/attendance-biometric') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/attendance-biometric')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  <span>Attendance — Bio-Metric/CCTV</span>
                </Link>
              )}

              {(isAllowed('faculty_assessment', '/dashboard/faculty/assessment') || isAllowed('hod_faculty_assessment', '/dashboard/faculty/assessment')) && (
                <Link href="/dashboard/faculty/assessment" data-active={isLinkActive('/dashboard/faculty/assessment') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/assessment')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                  <span>Assessment & Q-Bank</span>
                </Link>
              )}

              {(isAllowed('faculty_marks', '/dashboard/faculty/marks') || isAllowed('hod_faculty_marks', '/dashboard/faculty/marks') || isAllowed('faculty_assessment_marks', '/dashboard/faculty/marks')) && (
                <Link href="/dashboard/faculty/marks" data-active={isLinkActive('/dashboard/faculty/marks') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/marks')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                  </svg>
                  <span>Marks Entry &amp; Grading</span>
                </Link>
              )}

              {(isAllowed('faculty_logbook', '/dashboard/faculty/logbook') || isAllowed('faculty_reports_logbook', '/dashboard/faculty/reports/logbook')) && (
                <Link href="/dashboard/faculty/logbook" data-active={isLinkActive('/dashboard/faculty/logbook') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/logbook')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-[#F36C21]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                  <span>Academic Portfolio Entry &amp; Evaluation</span>
                </Link>
              )}

              {isAllowed('faculty_lessons', '/dashboard/faculty/lessons') && (
                <Link href="/dashboard/faculty/lessons" data-active={isLinkActive('/dashboard/faculty/lessons') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/lessons')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                  <span>Lesson Uploads</span>
                </Link>
              )}

              {isAllowed('faculty_placement', '/dashboard/faculty/placement') && (
                <Link href="/dashboard/faculty/placement" data-active={isLinkActive('/dashboard/faculty/placement') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/placement')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                  <span>Placement Drive</span>
                </Link>
              )}

              {isAllowed('faculty_internships', '/dashboard/faculty/internships') && (
                <Link href="/dashboard/faculty/internships" data-active={isLinkActive('/dashboard/faculty/internships') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/internships')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l9-5-9-5-9 5 9 5z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
                  </svg>
                  <span>Internships & Certs</span>
                </Link>
              )}

              {(isAllowed('faculty_repository', '/dashboard/admin/repository') || isAllowed('admin_repository', '/dashboard/admin/repository')) && (
                <Link href="/dashboard/admin/repository" data-active={isLinkActive('/dashboard/admin/repository') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/repository')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-indigo-300" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M10 13l2 2 4-4" />
                  </svg>
                  <span>Project Score & Repo</span>
                </Link>
              )}

              {isAllowed('faculty_notices', '/dashboard/faculty/notices') && (
                <Link href="/dashboard/faculty/notices" data-active={isLinkActive('/dashboard/faculty/notices') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/notices')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
                  </svg>
                  <span>Notices & Circulars</span>
                </Link>
              )}

              {isAllowed('faculty_library', '/dashboard/faculty/library') && (
                <Link href="/dashboard/faculty/library" data-active={isLinkActive('/dashboard/faculty/library') ? 'true' : undefined} className={getLinkClass('/dashboard/faculty/library')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                  <span>Digital Library</span>
                </Link>
              )}

              <Link href="/dashboard/hod/chat" data-active={isLinkActive('/dashboard/hod/chat') ? 'true' : undefined} className={getLinkClass('/dashboard/hod/chat')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                </svg>
                <span>Batch & Dept Chat</span>
              </Link>

              {/* ─── HOD: Dept MIS Reports Accordion ────────────────── */}
              {(isAllowed('hod_faculty_reports', '/dashboard/faculty/reports') ||
                isAllowed('hod_reports_attendance', '/dashboard/faculty/reports/attendance') ||
                isAllowed('hod_reports_theory_result', '/dashboard/faculty/reports/theory-result') ||
                isAllowed('hod_reports_marks', '/dashboard/hod/marks-report') ||
                isAllowed('hod_reports_logbook', '/dashboard/faculty/reports/logbook')) && (
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setMisReportsOpen(!misReportsOpen)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-r-xl font-bold transition-all group ${
                      pathname?.startsWith('/dashboard/faculty/reports') || pathname?.startsWith('/dashboard/hod/marks-report')
                        ? 'text-[#F36C21] bg-[#F36C21]/10 border-l-4 border-[#F36C21] shadow-xs'
                        : 'text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border-l-4 border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                      <span>Dept MIS Reports</span>
                    </div>
                    <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-[#11141A] dark:text-white font-black flex items-center justify-center text-xs">
                      {misReportsOpen ? '−' : '+'}
                    </span>
                  </button>

                  {misReportsOpen && (
                    <div className="pl-6 pr-1 space-y-1 pt-1 border-l-2 border-slate-200 dark:border-slate-800 ml-3">
                      {(isAllowed('hod_reports_attendance', '/dashboard/faculty/reports/attendance') || isAllowed('hod_faculty_reports')) && (
                        <Link
                          href="/dashboard/faculty/reports"
                          data-active={isLinkActive('/dashboard/faculty/reports') ? 'true' : undefined}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname === '/dashboard/faculty/reports' || pathname === '/dashboard/faculty/reports/attendance'
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#F36C21]"></span>
                          <span>1. Attendance Report</span>
                        </Link>
                      )}
                      {isAllowed('hod_reports_theory_result', '/dashboard/faculty/reports/theory-result') && (
                        <Link
                          href="/dashboard/faculty/reports/theory-result"
                          data-active={isLinkActive('/dashboard/faculty/reports/theory-result') ? 'true' : undefined}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname === '/dashboard/faculty/reports/theory-result'
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#FFB020]"></span>
                          <span>2. Theory Result</span>
                        </Link>
                      )}
                      {isAllowed('hod_reports_logbook', '/dashboard/faculty/reports/logbook') && (
                        <Link
                          href="/dashboard/faculty/reports/logbook"
                          data-active={isLinkActive('/dashboard/faculty/reports/logbook') ? 'true' : undefined}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname === '/dashboard/faculty/reports/logbook'
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#0E9F6E]"></span>
                          <span>3. Academic Portfolio</span>
                        </Link>
                      )}
                      {isAllowed('hod_reports_marks', '/dashboard/hod/marks-report') && (
                        <Link
                          href="/dashboard/hod/marks-report"
                          data-active={isLinkActive('/dashboard/hod/marks-report') ? 'true' : undefined}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                            pathname === '/dashboard/hod/marks-report'
                              ? 'font-black text-[#F36C21] bg-[#F36C21]/12 shadow-sm'
                              : 'font-medium text-[#475467] dark:text-slate-300 hover:text-[#11141A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#5B4BFF]"></span>
                          <span>4. Dept Exam Marks Report</span>
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : role === 'warden' ? (
            <>
              {isAllowed('warden_overview', '/dashboard/warden') && (
                <Link href="/dashboard/warden" data-active={isLinkActive('/dashboard/warden') ? 'true' : undefined} className={getLinkClass('/dashboard/warden')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                  </svg>
                  <span>Hostel Warden Console</span>
                </Link>
              )}

              {(isAllowed('warden_mess_menu', '/dashboard/warden#mess-menu') || isAllowed('warden_mess')) && (
                <Link href="/dashboard/warden#mess-menu" data-active={isLinkActive('/dashboard/warden#mess-menu') ? 'true' : undefined} className={getLinkClass('/dashboard/warden#mess-menu')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                  <span>Hostel Mess & Food Menu</span>
                </Link>
              )}

              {(isAllowed('warden_student_master', '/dashboard/admin/student-master') || isAllowed('warden_roster')) && (
                <Link href="/dashboard/admin/student-master" data-active={isLinkActive('/dashboard/admin/student-master') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/student-master')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l9-5-9-5-9 5 9 5z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
                  </svg>
                  <span>Resident Roster</span>
                </Link>
              )}

              {(isAllowed('warden_chat', '/dashboard/chat') || isAllowed('chat')) && (
                <Link href="/dashboard/chat" data-active={isLinkActive('/dashboard/chat') ? 'true' : undefined} className={getLinkClass('/dashboard/chat')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                  </svg>
                  <span>Hostel & Staff Chat</span>
                </Link>
              )}
            </>
          ) : role === 'clerk' ? (
            <>
              {isAllowed('clerk_overview', '/dashboard/clerk') && (
                <Link href="/dashboard/clerk" data-active={isLinkActive('/dashboard/clerk') ? 'true' : undefined} className={getLinkClass('/dashboard/clerk')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                  <span>Clerk Data Entry</span>
                </Link>
              )}

              {(isAllowed('clerk_staff_master', '/dashboard/clerk/staff-master') || isAllowed('clerk_staff_master', '/dashboard/admin/staff-master') || isAllowed('clerk_staff')) && (
                <Link href="/dashboard/clerk/staff-master" data-active={(isLinkActive('/dashboard/clerk/staff-master') || isLinkActive('/dashboard/admin/staff-master')) ? 'true' : undefined} className={getLinkClass('/dashboard/clerk/staff-master')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
                  </svg>
                  <span>Staff & Faculty Master</span>
                </Link>
              )}

              {(isAllowed('clerk_student_master', '/dashboard/clerk/student-master') || isAllowed('clerk_student_master', '/dashboard/admin/student-master') || isAllowed('clerk_student')) && (
                <Link href="/dashboard/clerk/student-master" data-active={(isLinkActive('/dashboard/clerk/student-master') || isLinkActive('/dashboard/admin/student-master')) ? 'true' : undefined} className={getLinkClass('/dashboard/clerk/student-master')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.26 10.147a60.436 60.436 0 00-.491 6.347A48.627 48.627 0 0112 20.904a48.627 48.627 0 018.232-4.41 60.46 60.46 0 00-.491-6.347m-15.482 0a50.57 50.57 0 00-2.658-.813A59.905 59.905 0 0112 3.493a59.902 59.902 0 0110.399 5.84c-.896.248-1.783.52-2.658.814m-15.482 0A50.697 50.697 0 0112 13.489a50.702 50.702 0 017.74-3.342M6.75 15a.75.75 0 100-1.5.75.75 0 000 1.5zm0 0v-3.675A55.378 55.378 0 0112 8.443m-7.007 11.55A5.981 5.981 0 006.75 15.75v-1.5" />
                  </svg>
                  <span>Student Roster Master</span>
                </Link>
              )}

              {isAllowed('clerk_attendance', '/dashboard/clerk/attendance') && (
                <Link href="/dashboard/clerk/attendance" data-active={isLinkActive('/dashboard/clerk/attendance') ? 'true' : undefined} className={getLinkClass('/dashboard/clerk/attendance')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                  </svg>
                  <span>Attendance Portal Sync</span>
                </Link>
              )}

              {isAllowed('clerk_attendance_mark', '/dashboard/clerk/attendance-mark') && (
                <Link href="/dashboard/clerk/attendance-mark" data-active={isLinkActive('/dashboard/clerk/attendance-mark') ? 'true' : undefined} className={getLinkClass('/dashboard/clerk/attendance-mark')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-[#5B4BFF]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                  <span>Attendance Mark</span>
                </Link>
              )}

              {(isAllowed('clerk_attendance_biometric', '/dashboard/clerk/attendance-biometric') || isAllowed('clerk_biometric')) && (
                <Link href="/dashboard/clerk/attendance-biometric" data-active={isLinkActive('/dashboard/clerk/attendance-biometric') ? 'true' : undefined} className={getLinkClass('/dashboard/clerk/attendance-biometric')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  <span>Attendance — Bio-Metric/CCTV</span>
                </Link>
              )}

              {isAllowed('clerk_assessment', '/dashboard/clerk/assessment') && (
                <Link href="/dashboard/clerk/assessment" data-active={isLinkActive('/dashboard/clerk/assessment') ? 'true' : undefined} className={getLinkClass('/dashboard/clerk/assessment')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                  <span>Assessment & Q-Bank</span>
                </Link>
              )}

              {(isAllowed('clerk_marks_report', '/dashboard/clerk/marks-report') || isAllowed('clerk_assessment', '/dashboard/clerk/assessment')) && (
                <Link href="/dashboard/clerk/marks-report" data-active={isLinkActive('/dashboard/clerk/marks-report') ? 'true' : undefined} className={getLinkClass('/dashboard/clerk/marks-report')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-[#5B4BFF]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                  </svg>
                  <span>Assessment Marks Report</span>
                </Link>
              )}

              {(isAllowed('clerk_subject_linker', '/dashboard/clerk/subject-linker') || isAllowed('admin_subject_linker', '/dashboard/admin/subject-linker') || isAllowed('clerk_subject') || isAllowed('admin_subject') || isAllowed('clerk.subject-linker')) && (
                <Link href="/dashboard/clerk/subject-linker" data-active={(isLinkActive('/dashboard/clerk/subject-linker') || isLinkActive('/dashboard/admin/subject-linker')) ? 'true' : undefined} className={getLinkClass('/dashboard/clerk/subject-linker')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-emerald-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                  </svg>
                  <span>Course & Subject Linker</span>
                </Link>
              )}


              {(isAllowed('clerk_hod_linker', '/dashboard/clerk/hod-linker') || isAllowed('admin_hod_linker', '/dashboard/admin/hod-linker') || isAllowed('clerk_staff_master') || isAllowed('clerk_subject_linker')) && (
                <Link href="/dashboard/clerk/hod-linker" data-active={(isLinkActive('/dashboard/clerk/hod-linker') || isLinkActive('/dashboard/admin/hod-linker')) ? 'true' : undefined} className={getLinkClass('/dashboard/clerk/hod-linker')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-indigo-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z" />
                  </svg>
                  <span>HOD Department Scope</span>
                </Link>
              )}

              <Link href="/dashboard/clerk/question-paper-designer" data-active={isLinkActive('/dashboard/clerk/question-paper-designer') ? 'true' : undefined} className={getLinkClass('/dashboard/clerk/question-paper-designer')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-orange-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <span>QP Designer (Submit HOD)</span>
              </Link>

              <Link href="/dashboard/clerk/timetable-designer" data-active={isLinkActive('/dashboard/clerk/timetable-designer') ? 'true' : undefined} className={getLinkClass('/dashboard/clerk/timetable-designer')}>
                <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-violet-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
                <span>Timetable Designer (Submit HOD)</span>
              </Link>

              {(isAllowed('clerk_placement', '/dashboard/clerk/placement') || isAllowed('placement')) && (
                <Link href="/dashboard/clerk/placement" data-active={isLinkActive('/dashboard/clerk/placement') ? 'true' : undefined} className={getLinkClass('/dashboard/clerk/placement')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                  <span>Placement Drive</span>
                </Link>
              )}

              {isAllowed('clerk_internships', '/dashboard/clerk/internships') && (
                <Link href="/dashboard/clerk/internships" data-active={isLinkActive('/dashboard/clerk/internships') ? 'true' : undefined} className={getLinkClass('/dashboard/clerk/internships')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l9-5-9-5-9 5 9 5z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
                  </svg>
                  <span>Internships & Certs</span>
                </Link>
              )}

              {(isAllowed('clerk_repository', '/dashboard/admin/repository') || isAllowed('admin_repository', '/dashboard/admin/repository') || isAllowed('repository')) && (
                <Link href="/dashboard/admin/repository" data-active={isLinkActive('/dashboard/admin/repository') ? 'true' : undefined} className={getLinkClass('/dashboard/admin/repository')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-indigo-300" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                  </svg>
                  <span>Academic Repository 📂</span>
                </Link>
              )}

              {isAllowed('clerk_library', '/dashboard/clerk/library') && (
                <Link href="/dashboard/clerk/library" data-active={isLinkActive('/dashboard/clerk/library') ? 'true' : undefined} className={getLinkClass('/dashboard/clerk/library')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                  <span>Digital Library</span>
                </Link>
              )}

              {isAllowed('clerk_notices', '/dashboard/clerk/notices') && (
                <Link href="/dashboard/clerk/notices" data-active={isLinkActive('/dashboard/clerk/notices') ? 'true' : undefined} className={getLinkClass('/dashboard/clerk/notices')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
                  </svg>
                  <span>Notices & Circulars</span>
                </Link>
              )}

              {(isAllowed('clerk_chat', '/dashboard/chat') || isAllowed('chat')) && (
                <Link href="/dashboard/chat" data-active={isLinkActive('/dashboard/chat') ? 'true' : undefined} className={getLinkClass('/dashboard/chat')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                  </svg>
                  <span>Batch & Dept Chat</span>
                </Link>
              )}
            </>
          ) : (
            <>
              {isAllowed('student_overview') && (
                <Link href="/dashboard/student" data-active={isLinkActive('/dashboard/student') ? 'true' : undefined} className={getLinkClass('/dashboard/student')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                  </svg>
                  <span>Dashboard</span>
                </Link>
              )}

              {isAllowed('student_profile') && (
                <Link href="/dashboard/student/profile" data-active={isLinkActive('/dashboard/student/profile') ? 'true' : undefined} className={getLinkClass('/dashboard/student/profile')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                  </svg>
                  <span>Student Profile</span>
                </Link>
              )}

              {(isAllowed('student_timetable', '/dashboard/student/timetable') || isAllowed('student_schedule', '/dashboard/student/schedule')) && (
                <Link href="/dashboard/student/timetable" data-active={isLinkActive('/dashboard/student/timetable') ? 'true' : undefined} className={getLinkClass('/dashboard/student/timetable')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span>Schedule</span>
                </Link>
              )}

              {isAllowed('student_medical_schedule', '/dashboard/student/medical-schedule') && (
                <Link href="/dashboard/student/medical-schedule" data-active={isLinkActive('/dashboard/student/medical-schedule') ? 'true' : undefined} className={getLinkClass('/dashboard/student/medical-schedule')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span>Medical Schedule</span>
                </Link>
              )}

              {isAllowed('student_attendance') && (
                <Link href="/dashboard/student/attendance" data-active={isLinkActive('/dashboard/student/attendance') ? 'true' : undefined} className={getLinkClass('/dashboard/student/attendance')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                  </svg>
                  <span>Attendance Portal Sync</span>
                </Link>
              )}

              {(isAllowed('student_attendance_biometric', '/dashboard/student/attendance-biometric') || isAllowed('student_biometric', '/dashboard/student/attendance-biometric')) && (
                <Link href="/dashboard/student/attendance-biometric" data-active={isLinkActive('/dashboard/student/attendance-biometric') ? 'true' : undefined} className={getLinkClass('/dashboard/student/attendance-biometric')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  <span>Attendance — Bio-Metric/CCTV</span>
                </Link>
              )}

              {isAllowed('student_assessment') && (
                <Link href="/dashboard/student/assessment" data-active={isLinkActive('/dashboard/student/assessment') ? 'true' : undefined} className={getLinkClass('/dashboard/student/assessment')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                  <span>Assessment & Tests</span>
                </Link>
              )}

              {(isAllowed('student_marks', '/dashboard/student/marks') || isAllowed('student_assessment', '/dashboard/student/assessment') || isAllowed('student_reports_theory_result', '/dashboard/student/reports/theory-result')) && (
                <Link href="/dashboard/student/marks" data-active={isLinkActive('/dashboard/student/marks') ? 'true' : undefined} className={getLinkClass('/dashboard/student/marks')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-[#00C48C]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                  </svg>
                  <span>Exam Marks & Results</span>
                </Link>
              )}

              {isAllowed('student_logbook', '/dashboard/student/logbook') && (
                <Link href="/dashboard/student/logbook" data-active={isLinkActive('/dashboard/student/logbook') ? 'true' : undefined} className={getLinkClass('/dashboard/student/logbook')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-[#F36C21]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                  <span>Seminars &amp; Academic Portfolio</span>
                </Link>
              )}

              {isAllowed('student_lessons') && (
                <Link href="/dashboard/student/lessons" data-active={isLinkActive('/dashboard/student/lessons') ? 'true' : undefined} className={getLinkClass('/dashboard/student/lessons')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                  <span>Lessons & Materials</span>
                </Link>
              )}

              {(isAllowed('student_repository', '/dashboard/student/repository') || isAllowed('repository')) && (
                <Link href="/dashboard/student/repository" data-active={isLinkActive('/dashboard/student/repository') ? 'true' : undefined} className={getLinkClass('/dashboard/student/repository')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-indigo-300" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                  </svg>
                  <span>My Repository</span>
                </Link>
              )}

              {(isAllowed('student_incubation', '/dashboard/student') || isAllowed('student_incubation_cell')) && (
                <Link href="/dashboard/student#incubation-cell" className={getLinkClass('/dashboard/student#incubation-cell')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110 text-purple-300" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  <span className="font-bold text-purple-200">Incubation Hub 🚀</span>
                </Link>
              )}

              {isAllowed('student_placement') && (
                <Link href="/dashboard/student/placement" data-active={isLinkActive('/dashboard/student/placement') ? 'true' : undefined} className={getLinkClass('/dashboard/student/placement')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                  <span>Placement Drive</span>
                </Link>
              )}

              {isAllowed('student_internships') && (
                <Link href="/dashboard/student/internships" data-active={isLinkActive('/dashboard/student/internships') ? 'true' : undefined} className={getLinkClass('/dashboard/student/internships')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l9-5-9-5-9 5 9 5z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
                  </svg>
                  <span>Internships & Certs</span>
                </Link>
              )}

              {isAllowed('student_notices') && (
                <Link href="/dashboard/student/notices" data-active={isLinkActive('/dashboard/student/notices') ? 'true' : undefined} className={getLinkClass('/dashboard/student/notices')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
                  </svg>
                  <span>Notices & Circulars</span>
                </Link>
              )}

              {isAllowed('student_library') && (
                <Link href="/dashboard/student/library" data-active={isLinkActive('/dashboard/student/library') ? 'true' : undefined} className={getLinkClass('/dashboard/student/library')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                  <span>Digital Library</span>
                </Link>
              )}

              {isAllowed('student_chat') && (
                <Link href="/dashboard/student/chat" data-active={isLinkActive('/dashboard/student/chat') ? 'true' : undefined} className={getLinkClass('/dashboard/student/chat')}>
                  <svg className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                  </svg>
                  <span>Batch & Dept Chat</span>
                </Link>
              )}
            </>
          )}
        </nav>
      </div>

      {/* Tenant Footer Badge */}
      <div className="pt-3 border-t border-slate-200 dark:border-white/10 text-[10px] text-[#6F7887] dark:text-gray-500 flex items-center justify-between font-mono">
        <span className="uppercase tracking-wider font-bold">Context</span>
        <span className="px-2 py-0.5 rounded-md bg-[#F36C21]/10 text-[#F36C21] border border-[#F36C21]/20 font-bold uppercase tracking-widest text-[9px]">
          {currentTenantSlug || 'srms'}
        </span>
      </div>
    </aside>
    </>
  );
}

