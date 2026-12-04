'use client';

import { useState, useEffect, useMemo } from 'react';
import { X } from "lucide-react";

import Sidebar from '../../../../components/Sidebar';
import Header from '../../../../components/Header';

const ActionButtons = ({ onView, onEdit, onDelete }: { onView: () => void, onEdit: () => void, onDelete?: () => void }) => (
  <div className="flex items-center justify-end gap-1.5">
    <button
      onClick={onView}
      className="p-1.5 text-[var(--color-success)] hover:text-white bg-[var(--color-success-tint)] hover:bg-[var(--color-success)] rounded-lg transition-all"
      title="View Detail"
    >
      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
    </button>
    <button
      onClick={onEdit}
      className="p-1.5 text-[var(--color-primary-700)] hover:text-white bg-[var(--color-primary-100)] hover:bg-[var(--color-primary-700)] rounded-lg transition-all"
      title="Edit"
    >
      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.83 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487zm0 0L19.5 7.125" />
      </svg>
    </button>
    {onDelete && (
      <button
        onClick={onDelete}
        className="p-1.5 text-[var(--color-danger)] hover:text-white bg-[var(--color-danger-tint)] hover:bg-[var(--color-danger)] rounded-lg transition-all"
        title="Delete"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
        </svg>
      </button>
    )}
  </div>
);

const TableSkeleton = ({ isLinker = false, rowCount = 8 }: { isLinker?: boolean; rowCount?: number }) => (
  <>
    {[...Array(rowCount)].map((_, rIdx) => (
      <tr key={rIdx} className="animate-pulse bg-[var(--color-bg-surface)] border-b border-[var(--color-border)]/50">
        {isLinker && (
          <td className="pl-5 text-center py-3">
            <div className="w-4 h-4 bg-slate-200 dark:bg-slate-800/80 rounded animate-pulse mx-auto"></div>
          </td>
        )}
        <td className="pl-3 py-3 text-center">
          <div className="w-4 h-3 bg-slate-200 dark:bg-slate-800/80 rounded animate-pulse mx-auto"></div>
        </td>
        <td className="w-12 text-center py-2.5">
          <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-800/80 animate-pulse mx-auto"></div>
        </td>
        <td className="py-3 px-3">
          <div className="w-20 h-3.5 bg-slate-200 dark:bg-slate-800/80 rounded animate-pulse"></div>
        </td>
        <td className="py-3 px-3">
          <div className="w-24 h-3.5 bg-slate-200 dark:bg-slate-800/80 rounded animate-pulse"></div>
        </td>
        <td className="py-3 px-3">
          <div className="space-y-1.5">
            <div className="w-32 h-3.5 bg-slate-200 dark:bg-slate-800/80 rounded animate-pulse"></div>
            <div className="w-20 h-2.5 bg-slate-100 dark:bg-slate-900/50 rounded animate-pulse"></div>
          </div>
        </td>
        <td className="py-3 px-3">
          <div className="w-28 h-3.5 bg-slate-200 dark:bg-slate-800/80 rounded animate-pulse"></div>
        </td>
        <td className="py-3 px-3">
          <div className="space-y-1.5">
            <div className="w-20 h-3.5 bg-slate-200 dark:bg-slate-800/80 rounded animate-pulse"></div>
            <div className="w-24 h-2.5 bg-slate-100 dark:bg-slate-900/50 rounded animate-pulse"></div>
          </div>
        </td>
        <td className="py-3 px-3">
          <div className="w-16 h-3.5 bg-slate-200 dark:bg-slate-800/80 rounded animate-pulse"></div>
        </td>
        <td className="py-3 px-3">
          <div className="w-20 h-5 bg-slate-200 dark:bg-slate-800/80 rounded-full animate-pulse"></div>
        </td>
        <td className="py-3 px-3">
          <div className="w-14 h-3.5 bg-slate-200 dark:bg-slate-800/80 rounded animate-pulse"></div>
        </td>
        <td className="py-3 px-3">
          <div className="w-16 h-5 bg-slate-200 dark:bg-slate-800/80 rounded-full animate-pulse"></div>
        </td>
        <td className="pr-5 py-3 text-right">
          <div className="flex items-center justify-end gap-1.5">
            <div className="w-6 h-6 bg-slate-200 dark:bg-slate-800/80 rounded-lg animate-pulse"></div>
            <div className="w-6 h-6 bg-slate-200 dark:bg-slate-800/80 rounded-lg animate-pulse"></div>
            <div className="w-6 h-6 bg-slate-200 dark:bg-slate-800/80 rounded-lg animate-pulse"></div>
          </div>
        </td>
      </tr>
    ))}
  </>
);

const FormSkeleton = () => (
  <div className="animate-pulse space-y-6 w-full py-4">
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      {[...Array(6)].map((_, i) => (
        <div key={i} className="space-y-2">
          <div className="h-3 bg-slate-200 dark:bg-slate-800/80 rounded w-1/4"></div>
          <div className="h-10 bg-slate-100 dark:bg-slate-900/60 rounded-xl w-full border border-[var(--color-border)]/50"></div>
        </div>
      ))}
    </div>
  </div>
);

const SlideOverSkeleton = () => (
  <div className="animate-pulse space-y-6 py-4 w-full">
    {[...Array(3)].map((_, sIdx) => (
      <div key={sIdx} className="space-y-3">
        <div className="h-3.5 bg-slate-200 dark:bg-slate-800/80 rounded w-1/5"></div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/50 rounded-xl p-3 space-y-2">
              <div className="h-2.5 bg-slate-200 dark:bg-slate-700/80 rounded w-1/2"></div>
              <div className="h-3.5 bg-slate-300 dark:bg-slate-600/60 rounded w-3/4"></div>
            </div>
          ))}
        </div>
      </div>
    ))}
  </div>
);

interface Student {
  id: string;
  name: string;
  rollno?: string;
  registration_no: string;
  is_active: boolean;
  admission_status?: string;
  created_at: string;
  college_name: string;
  course_code: string;
  academic_session: string;
  batch_code: string;
  batch_name?: string;
  admission_year?: number | string;
  residency_type?: string;
  admission_type?: string;
  photo_url?: string;
  father_name?: string;
  mother_name?: string;
  batch_id?: string;
  professional_id?: string;
  professional_phase?: string;
  group_id?: string;
  group_code?: string;
  group_name?: string;
  branch_id?: string;
  branch_code?: string;
}

function formatBatchLabel(batchVal: any): string {
  if (!batchVal) return '—';
  const str = String(batchVal).trim();
  const match = str.match(/(20\d\d)/);
  if (match) {
    return `${match[1]} Batch`;
  }
  if (str.toLowerCase().includes('batch')) return str;
  return `${str} Batch`;
}

interface ProfessionalPhase {
  id: string;
  name: string;
  phase_order?: number;
  course_cd?: string;
  academic_system?: string;
}

interface Group {
  id: string;
  code: string;
  name: string;
  college_id?: string;
  course_id?: string;
  batch_id?: string;
  department_id?: string;
  capacity?: number;
}

interface College {
  id: string;
  name: string;
  slug: string;
  code?: string;
  colg_cd?: string;
}

interface Course {
  id: string;
  code: string;
  name: string;
  college_id?: string;
  course_cd?: string;
  colg_cd?: string;
}

interface Batch {
  id: string;
  code: string;
  year: number;
  course_cd?: string;
  course_code?: string;
  college_id?: string;
  colg_cd?: string;
  batch_cd?: string;
}

interface AcademicSession {
  id: string;
  name: string;
  college_id?: string;
  colg_cd?: string;
  session_cd?: string;
  code?: string;
  session_name?: string;
}

interface Branch {
  id: string;
  code: string;
  name: string;
  college_id?: string;
  colg_cd?: string;
  branch_cd?: string;
  course_cd?: string;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || '/api/v1';

const SRMS_STUDENT_COLLEGE_OPTIONS = [
  { colg_cd: '1', label: '[Loc / Colg 1] SRMS CET, Bareilly (Engineering & Pharmacy)' },
  { colg_cd: '2', label: '[Loc / Colg 2] SRMS CETR, Bareilly (Engineering & Tech)' },
  { colg_cd: '3', label: '[Loc / Colg 3] SRMS CET, Lucknow / Unnao' },
  { colg_cd: '4', label: '[Loc / Colg 4] SRMS College of Pharmacy, Bareilly' },
  { colg_cd: '5', label: '[Loc / Colg 5] SRMS IBS, Lucknow (Management & Business)' },
  { colg_cd: '6', label: '[Loc / Colg 6] SRMS College of Nursing & Paramedical' },
  { colg_cd: '11', label: '[Loc / Colg 11] SRMS Institute of Medical Sciences (IMS)' },
];

const SRMS_STUDENT_COURSE_OPTIONS = [
  { course_cd: '1', label: '[#1] B.TECH.' },
  { course_cd: '2', label: '[#2] B.PHARM.' },
  { course_cd: '3', label: '[#3] MCA' },
  { course_cd: '4', label: '[#4] MBA' },
  { course_cd: '5', label: '[#5] M.TECH.' },
  { course_cd: '6', label: '[#6] M. PHARM.' },
  { course_cd: '12', label: '[#12] BBA' },
  { course_cd: '13', label: '[#13] BCA' },
];

const SRMS_STUDENT_BATCH_OPTIONS = [
  { batch_cd: "'18'", label: "Batch 2025 (Code '18')" },
  { batch_cd: "'17'", label: "Batch 2024 (Code '17')" },
  { batch_cd: "'16'", label: "Batch 2023 (Code '16')" },
  { batch_cd: "'15'", label: "Batch 2022 (Code '15')" },
  { batch_cd: "'14'", label: "Batch 2021 (Code '14')" },
];

const SRMS_STUDENT_BRANCH_OPTIONS = [
  { branch_cd: "'1'", label: "Branch 1 (CS / Core / Pharmaceutics)" },
  { branch_cd: "'2'", label: "Branch 2 (IT / Pharmacology)" },
  { branch_cd: "'3'", label: "Branch 3 (EC / Chemistry)" },
  { branch_cd: "'4'", label: "Branch 4 (EE / Pharmacognosy)" },
  { branch_cd: "'5'", label: "Branch 5 (EN / QA)" },
  { branch_cd: "'6'", label: "Branch 6 (ME)" },
  { branch_cd: "'7'", label: "Branch 7 (AI & ML)" },
];

const SRMS_STUDENT_SESSION_OPTIONS = [
  { session_cd: '16', label: 'Session 2026-2027 (Code 16)' },
  { session_cd: '15', label: 'Session 2025-2026 (Code 15)' },
  { session_cd: '14', label: 'Session 2024-2025 (Code 14)' },
  { session_cd: '13', label: 'Session 2023-2024 (Code 13)' },
];

export default function StudentMasterPage() {
  const [students, setStudents] = useState<Student[]>([]);
  const [colleges, setColleges] = useState<College[]>([]);
  const [allCourses, setAllCourses] = useState<Course[]>([]);
  const [allBatches, setAllBatches] = useState<Batch[]>([]);
  const [allSessions, setAllSessions] = useState<AcademicSession[]>([]);
  const [allBranches, setAllBranches] = useState<Branch[]>([]);
  const [allGroups, setAllGroups] = useState<Group[]>([]);

  // Filter console tenant-specific data (loaded dynamically from PostgreSQL)
  const [filterCourses, setFilterCourses] = useState<Course[]>([]);
  const [filterBatches, setFilterBatches] = useState<Batch[]>([]);
  const [filterBranches, setFilterBranches] = useState<Branch[]>([]);
  const [filterSessions, setFilterSessions] = useState<AcademicSession[]>([]);

  // Filtering states - defaults to all to show complete cohort on initial load
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCollege, setSelectedCollege] = useState('1');
  const [selectedCourse, setSelectedCourse] = useState('all');
  const [selectedBranch, setSelectedBranch] = useState('all');
  const [selectedBatch, setSelectedBatch] = useState('all');
  const [selectedSession, setSelectedSession] = useState('all');
  const [selectedResidency, setSelectedResidency] = useState('all');
  const [selectedGroup, setSelectedGroup] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState<'active' | 'inactive' | 'all'>('active');
  const [linkedOnly, setLinkedOnly] = useState(false);

  // View Mode switcher ('roster' vs 'linker') and phase/group linker state
  const [viewMode, setViewMode] = useState<'roster' | 'linker'>('roster');
  const [linkerMode, setLinkerMode] = useState<'phase' | 'group'>('phase');
  const [allProfessionals, setAllProfessionals] = useState<ProfessionalPhase[]>([]);
  const [selectedProfessionalFilter, setSelectedProfessionalFilter] = useState('all');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [targetProfessionalId, setTargetProfessionalId] = useState('');
  const [targetGroupId, setTargetGroupId] = useState('');
  const [isLinking, setIsLinking] = useState(false);
  const [isGroupLinking, setIsGroupLinking] = useState(false);
  const [isAdminRole, setIsAdminRole] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);

  const [metadataLoading, setMetadataLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 5000);
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const storedRole = (localStorage.getItem('role') || '').toUpperCase().trim();
      const userObj = JSON.parse(localStorage.getItem('user') || '{}');
      const userRole = String(userObj?.role || '').toUpperCase().trim();
      const assignedRoles: string[] = Array.isArray(userObj?.assigned_roles)
        ? userObj.assigned_roles.map((r: any) => String(r).toUpperCase().trim())
        : [];
      let jwtRole = '';
      const token = localStorage.getItem('token') || '';
      if (token.includes('.')) {
        const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        const payload = JSON.parse(atob(b64));
        jwtRole = String(payload?.role || '').toUpperCase().trim();
      }
      const resolvedRole = jwtRole || userRole || storedRole;
      const adminRoles = ['ADMIN', 'COLLEGE_ADMIN', 'SUPER_ADMIN'];
      setIsAdminRole(
        adminRoles.includes(resolvedRole) || assignedRoles.some((r) => adminRoles.includes(r)),
      );
    } catch {
      const fallbackRole = (localStorage.getItem('role') || '').toUpperCase().trim();
      setIsAdminRole(['ADMIN', 'COLLEGE_ADMIN', 'SUPER_ADMIN'].includes(fallbackRole));
    }
  }, []);

  // SRMS Live Student Sync Modal States
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [syncColgCd, setSyncColgCd] = useState('1');
  const [syncCoursesList, setSyncCoursesList] = useState<any[]>([]);
  const [syncCourseCd, setSyncCourseCd] = useState('1');
  const [syncBatchesList, setSyncBatchesList] = useState<any[]>([]);
  const [syncBatchCd, setSyncBatchCd] = useState("'18'");
  const [syncBranchesList, setSyncBranchesList] = useState<any[]>([]);
  const [syncBranchCd, setSyncBranchCd] = useState("'1'");
  const [syncSessionsList, setSyncSessionsList] = useState<any[]>(SRMS_STUDENT_SESSION_OPTIONS);
  const [syncSessionCd, setSyncSessionCd] = useState('16');
  const [syncType, setSyncType] = useState('');
  const [syncArrstdsts, setSyncArrstdsts] = useState("'1'");
  const [syncEndpointUrl, setSyncEndpointUrl] = useState('https://myportal.srms.ac.in/SRMSERP/FeeAdmin/GetColgWiseStudDt2');
  const [isEditingEndpoint, setIsEditingEndpoint] = useState(false);
  const [customPayloadText, setCustomPayloadText] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [loadingSyncMetadata, setLoadingSyncMetadata] = useState(false);
  const [syncResult, setSyncResult] = useState<{
    success: boolean;
    count: number;
    message: string;
    data?: any[];
  } | null>(null);

  // Excel Bulk Import States
  const [isExcelImportModalOpen, setIsExcelImportModalOpen] = useState(false);
  const [importTargetCollege, setImportTargetCollege] = useState('1');
  const [importTargetCourse, setImportTargetCourse] = useState('2');
  const [importTargetBranch, setImportTargetBranch] = useState("'1'");
  const [importTargetBatch, setImportTargetBatch] = useState("'18'");
  const [importFileName, setImportFileName] = useState('');
  const [importParsedRows, setImportParsedRows] = useState<any[]>([]);
  const [importingBulk, setImportingBulk] = useState(false);
  const [importResult, setImportResult] = useState<{
    success: boolean;
    total: number;
    createdCount: number;
    updatedCount: number;
    failedCount: number;
    failed: any[];
  } | null>(null);

  const [currentStep, setCurrentStep] = useState(1);
  const [editModeId, setEditModeId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 10;

  // Form State matching CreateStudentDto
  const [formData, setFormData] = useState({
    // Step 1: Academic & College Enrollment
    collegeId: '',
    collegeName: '',
    courseId: '',
    courseCode: '',
    professionalId: 'p1',
    professionalPhase: '1st Professional MBBS (Phase I)',
    sessionId: '',
    academicSession: '',
    batchId: '',
    batchCode: '',
    branchId: '',
    residencyType: 'Hosteller',
    admissionType: 'Government Quota',
    registrationNo: '',
    rollNo: '',
    admissionDate: new Date().toISOString().split('T')[0],

    // Step 2: Personal Information
    firstName: '',
    middleName: '',
    lastName: '',
    gender: 'Male',
    dob: '2002-05-15',
    bloodGroup: 'B+',
    nationality: 'Indian',
    religion: 'Hinduism',
    category: 'General',
    caste: '',
    aadhaarNo: '',
    panNo: '',
    passportNo: '',
    maritalStatus: 'Single',
    mobileNumber: '',
    emailAddress: '',

    // Step 3: Parents & Addresses
    fatherName: '',
    fatherOccupation: '',
    fatherMobile: '',
    motherName: '',
    motherOccupation: '',
    motherMobile: '',
    annualIncome: 800000,
    permanentAddress1: '',
    permanentAddress2: '',
    permanentCity: '',
    permanentDistrict: '',
    permanentState: '',
    permanentPincode: '',
    sameAsPermanent: true,

    // Step 4: Academic History & NEET
    class10Board: 'CBSE',
    class10Pct: 90,
    class12Board: 'CBSE',
    class12Physics: 90,
    class12Chemistry: 90,
    class12Biology: 95,
    class12English: 85,
    class12Pct: 90,
    neetRollNo: '',
    neetScore: 600,
    neetPercentile: 98.5,
    neetAirRank: 5000,

    // Step 5: Hostel, Transport & Banking
    hostelRequired: true,
    hostelName: 'Charak Hostel Block A',
    roomNumber: 'A-201',
    busRequired: false,
    libraryCardNo: '',
    bankName: 'State Bank of India',
    accountNumber: '',
    ifscCode: '',

    // Step 6: Medical & Declaration
    vaccinationStatus: 'Fully Vaccinated',
    admissionStatus: 'CONFIRMED',
    declarationSigned: false,
    photoUrl: '',
  });

  // â”€â”€ View Student Modal State â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const [viewStudent, setViewStudent] = useState<any | null>(null);
  const [viewStudentIdx, setViewStudentIdx] = useState<number>(0);
  const [viewLoading, setViewLoading] = useState(false);

  const handleViewStudent = async (studentId: string) => {
    const idx = students.findIndex((s) => s.id === studentId);
    const selectedStudent = idx >= 0 ? students[idx] : null;
    setViewStudentIdx(idx >= 0 ? idx : 0);
    if (selectedStudent) {
      setViewStudent(selectedStudent);
    }
    setViewLoading(true);
    try {
      const token = localStorage.getItem('token') || '';
      const tenantSlug = getActiveTenantSlug();
      const res = await fetch(`${API_BASE}/student-master/${studentId}?tenant=${tenantSlug}`, {
        headers: { 'Authorization': `Bearer ${token}` },
      });
      const result = await res.json();
      if (result.data) {
        setViewStudent((prev: any) => ({
          ...(selectedStudent || {}),
          ...(prev || {}),
          ...result.data,
        }));
      }
    } catch (err) {
      console.error('Failed to fetch student detail', err);
    } finally {
      setViewLoading(false);
    }
  };

  const handleViewNav = async (direction: 'prev' | 'next') => {
    const newIdx = direction === 'prev' ? viewStudentIdx - 1 : viewStudentIdx + 1;
    if (newIdx < 0 || newIdx >= students.length) return;
    setViewStudentIdx(newIdx);
    await handleViewStudent(students[newIdx].id);
  };

  const handlePrint = () => {
    window.print();
  };

  // Fetch initial master lists and default BTech CS cohort
  useEffect(() => {
    fetchMetadata();
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedCollege, selectedCourse, selectedBatch, selectedBranch, selectedSession, selectedResidency, selectedGroup, selectedProfessionalFilter, linkedOnly, viewMode]);

  // Form-level tenant-specific data (loaded when college is selected in form)
  const filteredCourses = allCourses;
  const filteredSessions = allSessions;

  // Dynamically filter branches in wizard form modal based on selected course
  const formFilteredBranches = useMemo(() => {
    if (!formData.courseId) return [];
    const filtered = allBranches.filter(b => String(b.course_cd) === String(formData.courseId));
    const seen = new Set<string>();
    const uniqueList: Branch[] = [];
    for (const b of (filtered.length > 0 ? filtered : allBranches)) {
      const key = `${b.branch_cd || b.code}_${b.name}`;
      if (!seen.has(key)) {
        seen.add(key);
        uniqueList.push(b);
      }
    }
    return uniqueList;
  }, [allBranches, formData.courseId]);

  // Dynamically filter batches in wizard form modal based on selected course
  const filteredBatches = useMemo(() => {
    let list = allBatches;
    if (formData.courseId) {
      list = list.filter(b => String(b.course_cd) === String(formData.courseId));
    }
    const seen = new Set<string>();
    const uniqueList: Batch[] = [];
    for (const b of list) {
      const key = `${b.batch_cd || b.code}_${b.year}_${b.code}`;
      if (!seen.has(key)) {
        seen.add(key);
        uniqueList.push(b);
      }
    }
    return uniqueList.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
  }, [allBatches, formData.courseId]);

  // Dynamically filter branches in filter console based on selectedCourse
  const displayedFilterBranches = useMemo(() => {
    if (selectedCourse === 'all') return [];
    const sourceBranches = allBranches.length > 0 ? allBranches : filterBranches;
    const list = sourceBranches.filter(b => String(b.course_cd) === String(selectedCourse));
    const seen = new Set<string>();
    const uniqueList: Branch[] = [];
    for (const b of list) {
      const key = `${b.branch_cd || b.code}_${b.name}`;
      if (!seen.has(key)) {
        seen.add(key);
        uniqueList.push(b);
      }
    }
    return uniqueList;
  }, [allBranches, filterBranches, selectedCourse]);

  // Dynamically filter batches in filter console based on selectedCourse
  const displayedFilterBatches = useMemo(() => {
    if (selectedCourse === 'all') return [];
    const sourceBatches = allBatches.length > 0 ? allBatches : filterBatches;
    const list = sourceBatches.filter(b => !b.course_cd || String(b.course_cd) === String(selectedCourse));
    const seen = new Set<string>();
    const uniqueList: Batch[] = [];
    for (const b of list) {
      const key = `${b.batch_cd || b.code}_${b.year}`;
      if (!seen.has(key)) {
        seen.add(key);
        uniqueList.push(b);
      }
    }
    return uniqueList.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
  }, [allBatches, filterBatches, selectedCourse]);

  // Load all tenant master data for a given college slug
  const loadTenantData = async (slug: string) => {
    setMetadataLoading(true);
    try {
      const token = localStorage.getItem('token') || '';
      const headers = { 'Authorization': `Bearer ${token}` };
      const [resCrs, resBat, resSess, resBr, resProf, resGrp] = await Promise.all([
        fetch(`${API_BASE}/college-master/courses?tenant=${slug}`, { headers }),
        fetch(`${API_BASE}/college-master/batches?tenant=${slug}`, { headers }),
        fetch(`/api/srms/sessions?tenant=${slug}`).catch(() => fetch(`${API_BASE}/college-master/sessions?tenant=${slug}`, { headers })),
        fetch(`${API_BASE}/college-master/branches?tenant=${slug}`, { headers }),
        fetch(`${API_BASE}/college-master/professionals?tenant=${slug}`, { headers }),
        fetch(`${API_BASE}/college-master/groups?tenant=${slug}`, { headers }),
      ]);
      const [crs, bats, sess, branches, profs, grps] = await Promise.all([
        resCrs.json().catch(() => ({ data: [] })),
        resBat.json().catch(() => ({ data: [] })),
        resSess.json().catch(() => ({ data: [] })),
        resBr.json().catch(() => ({ data: [] })),
        resProf.json().catch(() => ({ data: [] })),
        resGrp.json().catch(() => ({ data: [] })),
      ]);

      const crsList = Array.isArray(crs) ? crs : (crs.data || []);
      const batsList = Array.isArray(bats) ? bats : (bats.data || []);
      const sessList = Array.isArray(sess) ? sess : (sess.data || []);
      const brList = Array.isArray(branches) ? branches : (branches.data || []);

      const courseSeen = new Set<string>();
      const mappedCourses: Course[] = [];
      for (const c of crsList) {
        if (!c || c.is_active === false) continue;
        const rawCode = String(c.course_cd || c.code || c.id || '').trim();
        const dedupKey = rawCode.toLowerCase();
        if (!dedupKey || courseSeen.has(dedupKey)) continue;
        courseSeen.add(dedupKey);
        mappedCourses.push({
          id: rawCode,
          code: rawCode,
          course_cd: rawCode,
          name: String(c.name || c.course_name || `Course ${rawCode}`).trim(),
          college_id: c.college_id || c.colg_cd,
        });
      }
      mappedCourses.sort((a, b) => {
        const na = Number(a.course_cd || a.code);
        const nb = Number(b.course_cd || b.code);
        if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
        return String(a.name).localeCompare(String(b.name));
      });

      const mappedBatches: Batch[] = batsList.map((b: any) => ({
        id: String(b.batch_cd || b.code || b.batch_name || b.year || b.id),
        code: String(b.batch_name || b.year || b.batch_cd || b.code),
        batch_cd: String(b.batch_cd || b.code || b.year),
        year: Number(b.batch_name) || Number(b.year) || Number(b.code) || 2025,
        course_cd: b.course_cd ? String(b.course_cd) : b.course_code ? String(b.course_code) : undefined,
        college_id: b.college_id || b.colg_cd,
      }));

      const mappedSessions: AcademicSession[] = sessList.map((s: any) => ({
        id: String(s.session_cd || s.code || s.name || s.id),
        code: String(s.session_cd || s.code || s.name),
        session_cd: String(s.session_cd || s.code || s.name),
        name: s.session_name || s.name || s.code,
        college_id: s.college_id || s.colg_cd,
      }));

      const mappedBranches: Branch[] = brList.map((b: any) => {
        let bName = String(b.name || b.branch_name || '').trim();
        if (!bName || bName === '-' || bName === 'null' || bName === 'undefined') {
          bName = 'Core Branch';
        }
        return {
          id: String(b.branch_cd || b.code || b.id),
          code: String(b.branch_cd || b.code || b.id),
          branch_cd: String(b.branch_cd || b.code || b.id),
          name: bName,
          college_id: b.college_id || b.colg_cd,
          course_cd: b.course_cd ? String(b.course_cd) : undefined,
        };
      });

      return {
        courses: mappedCourses,
        batches: mappedBatches,
        sessions: mappedSessions,
        branches: mappedBranches,
        professionals: profs.data || [],
        groups: grps.data || [],
      };
    } catch (err) {
      console.error('Failed to load tenant data for slug:', slug, err);
      return { courses: [], batches: [], sessions: [], branches: [], professionals: [], groups: [] };
    } finally {
      setMetadataLoading(false);
    }
  };

  // When college selection changes in form, fetch that college's data
  const handleCollegeChange = async (cId: string) => {
    const college = colleges.find((c) => c.code === cId || c.colg_cd === cId || c.slug === cId || c.id === cId);
    const colCode = college?.code || college?.colg_cd || cId;
    const colName = college?.name || '';
    const colSlug = college?.slug || '';
    setFormData((prev) => ({
      ...prev,
      collegeId: colCode,
      collegeName: colName,
      courseId: '',
      courseCode: '',
      sessionId: '',
      academicSession: '',
      batchId: '',
      batchCode: '',
      branchId: '',
    }));
    if (colSlug) {
      const data = await loadTenantData(colSlug);
      setAllCourses(data.courses);
      setAllBatches(data.batches);
      setAllSessions(data.sessions);
      setAllBranches(data.branches);
      setAllProfessionals(data.professionals);
      if (data.professionals && data.professionals.length > 0) {
        setTargetProfessionalId(data.professionals[0].id);
      }
    }
  };

  // When filter console college changes, load that college's data & fetch students
  const handleFilterCollegeChange = async (cId: string) => {
    setSelectedStudentIds([]);
    setSelectedCollege(cId);
    setSelectedCourse('all');
    setSelectedBatch('all');
    setSelectedBranch('all');
    setSelectedSession('all');
    setSelectedGroup('all');
    setSelectedProfessionalFilter('all');
    if (cId === 'all') {
      setFilterCourses([]);
      setFilterBatches([]);
      setFilterBranches([]);
      setFilterSessions([]);
      fetchStudents({
        collegeId: 'all',
        courseId: 'all',
        batchId: 'all',
        branchId: 'all',
        sessionId: 'all',
        residencyType: 'all',
        groupId: 'all',
        professionalPhase: 'all',
      });
      return;
    }
    const college = colleges.find((c) => c.code === cId || c.colg_cd === cId || c.slug === cId || c.id === cId);
    if (college?.slug) {
      const data = await loadTenantData(college.slug);
      setFilterCourses(data.courses || []);
      setFilterBatches(data.batches || []);
      setFilterBranches(data.branches || []);
      setFilterSessions(data.sessions || []);
      setAllProfessionals(data.professionals || []);
      setAllGroups(data.groups || []);
      if (data.professionals && data.professionals.length > 0) {
        setTargetProfessionalId(data.professionals[0].id);
      }
      if (data.groups && data.groups.length > 0) {
        setTargetGroupId(data.groups[0].id);
      }
      fetchStudents({
        overrideTenant: college.slug,
        collegeId: college.code || college.colg_cd || cId,
        courseId: 'all',
        batchId: 'all',
        branchId: 'all',
        sessionId: 'all',
        residencyType: 'all',
        groupId: 'all',
        professionalPhase: 'all',
      });
    }
  };

  // When course selection changes in filter console
  const handleFilterCourseChange = async (crsVal: string) => {
    setSelectedCourse(crsVal);
    setSelectedBranch('all');
    setSelectedBatch('all');

    fetchStudents({ courseId: crsVal, branchId: 'all', batchId: 'all' });
  };

  // When branch selection changes in filter console
  const handleFilterBranchChange = async (brVal: string) => {
    setSelectedBranch(brVal);
    setSelectedBatch('all');

    fetchStudents({ branchId: brVal, batchId: 'all' });
  };

  // When course selection changes in modal form
  const handleCourseChange = async (crsId: string) => {
    const crs = allCourses.find((c) => c.course_cd === crsId || c.code === crsId || c.id === crsId);
    const crsCode = crs ? (crs.course_cd || crs.code) : crsId;

    const matchingBranches = allBranches.filter(b => String(b.course_cd) === String(crsCode));
    const autoBranchId = matchingBranches.length === 1 ? (matchingBranches[0].branch_cd || matchingBranches[0].code) : '';

    setFormData((prev) => ({
      ...prev,
      courseId: crsCode,
      courseCode: crsCode,
      batchId: '',
      batchCode: '',
      branchId: autoBranchId,
    }));
  };

  const generateRegistrationNumber = async (selectedSessionName?: string, currentCollegeId?: string) => {
    const sName = selectedSessionName || formData.academicSession || allSessions[0]?.name || allSessions[0]?.session_name || '2026-2027';
    const match = sName.match(/\d{4}/);
    const year = match ? match[0] : new Date().getFullYear().toString();
    const cId = currentCollegeId || formData.collegeId;
    const formCollege = colleges.find((c) => c.code === cId || c.colg_cd === cId || c.id === cId || c.slug === cId);
    const tenantSlug = formCollege?.slug || getActiveTenantSlug();
    try {
      const res = await fetch(`${API_BASE}/student-master/next-registration-no?tenant=${tenantSlug}&sessionYear=${year}`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token') || ''}`,
        },
      });
      const result = await res.json();
      const reg = result?.data?.registrationNo || result?.registrationNo;
      if (reg) {
        setFormData((prev) => ({
          ...prev,
          registrationNo: reg,
        }));
        return reg;
      }
    } catch (err) {
      console.error('Failed to generate registration number', err);
    }
    const fallbackReg = `${year}${String(Math.floor(1000 + Math.random() * 9000))}`;
    setFormData((prev) => ({
      ...prev,
      registrationNo: prev.registrationNo || fallbackReg,
    }));
    return fallbackReg;
  };

  // When session selection changes, generate auto-reg number
  const handleSessionChange = async (sessId: string) => {
    const sess = allSessions.find((s) => s.session_cd === sessId || s.code === sessId || s.name === sessId || s.id === sessId);
    const sessCode = sess ? (sess.session_cd || sess.code || sess.name) : sessId;
    const sessName = sess ? sess.name : sessId;
    setFormData((prev) => ({
      ...prev,
      sessionId: sessCode,
      academicSession: sessName,
    }));

    if (sessName && !editModeId) {
      await generateRegistrationNumber(sessName);
    }
  };

  const handleBatchChange = (bId: string) => {
    const bat = allBatches.find((b) => b.batch_cd === bId || b.code === bId || String(b.year) === bId || b.id === bId);
    const batchCode = bat ? (bat.batch_cd || bat.code || String(bat.year)) : bId;
    setFormData((prev) => ({
      ...prev,
      batchId: batchCode,
      batchCode: batchCode,
    }));
  };

  const fetchMetadata = async () => {
    try {
      const token = localStorage.getItem('token') || '';
      const headers = { 'Authorization': `Bearer ${token}` };

      // Extract tenant slug from JWT token (most reliable source)
      let jwtTenantSlug: string | null = null;
      let jwtColgCd: string | null = null;
      try {
        if (token) {
          const payload = JSON.parse(atob(token.split('.')[1]));
          jwtTenantSlug = payload?.tenant_slug || payload?.tenantId || null;
          jwtColgCd = payload?.colg_cd ? String(payload.colg_cd) : null;
        }
      } catch { }

      // 1. Fetch all colleges (tenants) from public schema
      const resCol = await fetch(`${API_BASE}/college-master/colleges`, { headers });
      const cols = await resCol.json();
      const rawCols = cols.data || [];
      const collegeList: College[] = rawCols.map((c: any) => ({
        id: String(c.code || c.colg_cd || c.slug || c.id),
        code: String(c.code || c.colg_cd || c.id),
        colg_cd: String(c.colg_cd || c.code || c.id),
        name: c.name,
        slug: c.slug || c.id,
      }));
      setColleges(collegeList);

      // 2. Auto-load data from active college
      // Priority: JWT token tenant > localStorage > first college
      if (collegeList.length > 0) {
        const savedSlug = jwtTenantSlug || (typeof window !== 'undefined' ? (localStorage.getItem('tenantSlug') || localStorage.getItem('selectedTenant')) : null);
        const savedColgCd = jwtColgCd || (typeof window !== 'undefined' ? localStorage.getItem('colg_cd') : null);

        const defaultCollege = collegeList.find(c =>
          (savedSlug && (c.slug === savedSlug || c.id === savedSlug)) ||
          (savedColgCd && (String((c as any).colg_cd) === savedColgCd || String(c.id) === savedColgCd || String(c.code) === savedColgCd))
        ) || collegeList[0];

        const defaultColgCd = defaultCollege.code || defaultCollege.colg_cd || defaultCollege.slug || '1';
        setSelectedCollege(defaultColgCd);

        const data = await loadTenantData(defaultCollege.slug);
        setAllCourses(data.courses || []);
        setAllBatches(data.batches || []);
        setAllSessions(data.sessions || []);
        setAllBranches(data.branches || []);
        setAllProfessionals(data.professionals || []);
        setAllGroups(data.groups || []);

        // Also set filter state for default college
        setFilterCourses(data.courses || []);
        setFilterBatches(data.batches || []);
        setFilterBranches(data.branches || []);
        setFilterSessions(data.sessions || []);

        if (data.professionals && data.professionals.length > 0) {
          setTargetProfessionalId(data.professionals[0].id);
        }
        if (data.groups && data.groups.length > 0) {
          setTargetGroupId(data.groups[0].id);
        }

        // 3. Pick first course, branch, and latest batch dynamically (no BTech/CS hardcoding)
        const courseList = data.courses || [];
        const defaultCourseObj = courseList[0];
        const defaultCourseCd = defaultCourseObj?.course_cd || defaultCourseObj?.code || 'all';

        const branchList = data.branches || [];
        const defaultBranchObj = branchList[0];
        const defaultBranchCd = defaultBranchObj?.branch_cd || defaultBranchObj?.code || 'all';

        const batchList = data.batches || [];
        const sortedBatches = [...batchList].sort((a: Batch, b: Batch) => (Number(b.year) || 0) - (Number(a.year) || 0));
        const defaultBatchObj = sortedBatches[0];
        const defaultBatchCd = defaultBatchObj?.batch_cd || defaultBatchObj?.code || 'all';

        // Keep initial filter dropdowns open to 'all' so cohort table shows all students on page load
        setSelectedCourse('all');
        setSelectedBranch('all');
        setSelectedBatch('all');

        // Fetch students — start with all filters open so data always shows
        fetchStudents({
          overrideTenant: defaultCollege.slug,
          collegeId: defaultColgCd,
          courseId: 'all',
          branchId: 'all',
          batchId: 'all',
          sessionId: 'all',
          residencyType: 'all',
          groupId: 'all',
          professionalPhase: 'all',
        });
      }
    } catch (err) {
      console.error('Failed to fetch metadata', err);
    }
  };


  const getActiveTenantSlug = () => {
    const savedSlug = typeof window !== 'undefined' ? localStorage.getItem('tenantSlug') : null;
    const activeCollege = selectedCollege !== 'all'
      ? colleges.find((c) => c.code === selectedCollege || c.colg_cd === selectedCollege || c.id === selectedCollege || c.slug === selectedCollege)
      : colleges.find((c) => c.slug === savedSlug || c.slug === 'srms-cet-bareilly') || colleges[0];
    return activeCollege?.slug || savedSlug || 'srms-cet-bareilly';
  };

  const activeModalCollege = colleges.find((c) => c.code === formData.collegeId || c.colg_cd === formData.collegeId || c.slug === formData.collegeId || c.id === formData.collegeId);
  const activeModalCourse = filteredCourses.find((c) => c.course_cd === formData.courseId || c.code === formData.courseId || c.id === formData.courseId);

  const isFormMedicalCourse = Boolean(
    (formData.courseId && typeof formData.courseId === 'string' && formData.courseId.toLowerCase().includes('mbbs')) ||
    (activeModalCourse?.name && activeModalCourse.name.toLowerCase().includes('mbbs')) ||
    (activeModalCourse?.name && activeModalCourse.name.toLowerCase().includes('medical')) ||
    (activeModalCollege?.name && activeModalCollege.name.toLowerCase().includes('ims')) ||
    (activeModalCollege?.slug && activeModalCollege.slug.toLowerCase().includes('ims'))
  );

  useEffect(() => {
    if (isModalOpen) {
      const currentPhase = formData.professionalPhase || '';
      if (!isFormMedicalCourse && (currentPhase.includes('MBBS') || currentPhase.includes('Phase'))) {
        setFormData(prev => ({ ...prev, professionalPhase: 'Semester 1 (1st Year)' }));
      } else if (isFormMedicalCourse && currentPhase.includes('Semester')) {
        setFormData(prev => ({ ...prev, professionalPhase: '1st Professional MBBS (Phase I)' }));
      }
    }
  }, [isFormMedicalCourse, isModalOpen]);

  const fetchStudents = async (overrides?: {
    overrideTenant?: string;
    collegeId?: string;
    courseId?: string;
    batchId?: string;
    branchId?: string;
    sessionId?: string;
    residencyType?: string;
    groupId?: string;
    professionalPhase?: string;
    linkedOnly?: boolean;
    status?: 'active' | 'inactive' | 'all';
    search?: string;
  }) => {
    setLoading(true);
    try {
      const token = localStorage.getItem('token') || '';
      const cId = overrides?.collegeId !== undefined ? overrides.collegeId : selectedCollege;
      const targetCollege = cId !== 'all' ? colleges.find(c => c.code === cId || c.colg_cd === cId || c.id === cId || c.slug === cId) : colleges[0];
      const tenantSlug = overrides?.overrideTenant || targetCollege?.slug || getActiveTenantSlug();

      const crsId = overrides?.courseId !== undefined ? overrides.courseId : selectedCourse;
      const batId = overrides?.batchId !== undefined ? overrides.batchId : selectedBatch;
      const brId = overrides?.branchId !== undefined ? overrides.branchId : selectedBranch;
      const sessId = overrides?.sessionId !== undefined ? overrides.sessionId : selectedSession;
      const resType = overrides?.residencyType !== undefined ? overrides.residencyType : selectedResidency;
      const grpId = overrides?.groupId !== undefined ? overrides.groupId : selectedGroup;
      const profFilter = overrides?.professionalPhase !== undefined ? overrides.professionalPhase : selectedProfessionalFilter;
      const lkOnly = overrides?.linkedOnly !== undefined ? overrides.linkedOnly : linkedOnly;
      const statusVal = overrides?.status !== undefined ? overrides.status : selectedStatus;
      const qSearch = overrides?.search !== undefined ? overrides.search : searchQuery;

      const buildUrl = (tenant: string, skipCollegeFilter = false) => {
        let url = `${API_BASE}/student-master?tenant=${tenant}`;
        if (qSearch) url += `&search=${encodeURIComponent(qSearch)}`;
        if (!skipCollegeFilter && cId !== 'all') {
          const colgCode = targetCollege?.code || targetCollege?.colg_cd || cId;
          url += `&collegeId=${encodeURIComponent(colgCode)}`;
        } else if (skipCollegeFilter || cId === 'all') {
          url += `&collegeId=all`;
        }
        if (crsId !== 'all') {
          const crsObj = filterCourses.find(c => c.course_cd === crsId || c.code === crsId || c.id === crsId);
          url += `&courseId=${encodeURIComponent(crsObj?.course_cd || crsObj?.code || crsId)}`;
        }
        if (batId !== 'all') {
          const batObj = filterBatches.find(
            (b) =>
              (crsId === 'all' || !b.course_cd || String(b.course_cd) === String(crsId)) &&
              (b.batch_cd === batId || b.code === batId || String(b.year) === batId || b.id === batId),
          ) || filterBatches.find(b => b.batch_cd === batId || b.code === batId || String(b.year) === batId || b.id === batId);
          url += `&batchId=${encodeURIComponent(batObj?.batch_cd || batObj?.code || batId)}`;
        }
        if (brId !== 'all') {
          const brObj = filterBranches.find(
            (b) =>
              (crsId === 'all' || !b.course_cd || String(b.course_cd) === String(crsId)) &&
              (b.branch_cd === brId || b.code === brId || b.id === brId),
          ) || filterBranches.find(b => b.branch_cd === brId || b.code === brId || b.id === brId);
          url += `&branchId=${encodeURIComponent(brObj?.branch_cd || brObj?.code || brId)}`;
        }
        if (sessId !== 'all') {
          const sessObj = filterSessions.find(s => s.session_cd === sessId || s.code === sessId || s.name === sessId || s.id === sessId);
          url += `&sessionId=${encodeURIComponent(sessObj?.session_cd || sessObj?.code || sessId)}`;
        }
        if (resType !== 'all') url += `&residencyType=${encodeURIComponent(resType)}`;
        if (grpId !== 'all') url += `&groupId=${encodeURIComponent(grpId)}`;
        if (profFilter !== 'all') url += `&professionalPhase=${encodeURIComponent(profFilter)}`;
        if (lkOnly) url += `&linkedOnly=true`;
        if (statusVal) url += `&status=${encodeURIComponent(statusVal)}`;
        return url;
      };

      // 1. Try local DB first (with college filter)
      const res = await fetch(buildUrl(tenantSlug), {
        headers: { 'Authorization': `Bearer ${token}` },
      });
      const result = await res.json();
      let list: Student[] = Array.isArray(result)
        ? result
        : Array.isArray(result?.data?.data)
          ? result.data.data
          : Array.isArray(result?.data)
            ? result.data
            : [];

      // 2. If local DB is empty, query ALL tenants WITHOUT college filter to get cross-tenant data
      if (list.length === 0) {
        try {
          const allRes = await fetch(buildUrl('all', true), {  // skipCollegeFilter=true
            headers: { 'Authorization': `Bearer ${token}` },
          });
          const allResult = await allRes.json();
          const allList: Student[] = Array.isArray(allResult)
            ? allResult
            : Array.isArray(allResult?.data?.data)
              ? allResult.data.data
              : Array.isArray(allResult?.data)
                ? allResult.data
                : [];
          if (allList.length > 0) {
            list = allList;
          }
        } catch (fallbackErr) {
          console.warn('Fallback all-tenant fetch failed:', fallbackErr);
        }
      }


      const seen = new Set<string>();
      const deduped = list.filter((s) => {
        const key = s.id || s.registration_no || s.rollno;
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      setStudents(deduped);
      const validIds = new Set(deduped.map((s) => s.id));
      setSelectedStudentIds((prev) => prev.filter((id) => validIds.has(id)));
    } catch (err) {
      console.error('Failed to fetch students', err);
    } finally {
      setLoading(false);
    }
  };


  const handleEdit = async (studentId: string) => {
    try {
      const token = localStorage.getItem('token') || '';
      const tenantSlug = getActiveTenantSlug();
      const res = await fetch(`${API_BASE}/student-master/${studentId}?tenant=${tenantSlug}`, {
        headers: { 'Authorization': `Bearer ${token}` },
      });
      const result = await res.json();
      if (result.data) {
        const studentData = result.data;
        const currentStudent = students.find((s) => s.id === studentId);
        const resolvedPhoto = studentData.photoUrl || currentStudent?.photo_url || studentData.photo_url || '';

        setFormData((prev) => ({
          ...prev,
          ...studentData,
          photoUrl: resolvedPhoto,
          collegeId: studentData.collegeId || currentStudent?.college_name || selectedCollege || '1',
          professionalPhase: studentData.professionalPhase || studentData.professional_phase || prev.professionalPhase || 'Semester 1 (1st Year)',
          declarationSigned: true, // Auto sign declaration for edit
        }));

        // Load tenant data for the student's college
        const studentCollege = colleges.find((c) => c.id === studentData.collegeId || c.code === studentData.collegeId || c.colg_cd === studentData.collegeId || c.slug === studentData.collegeId);
        const colSlug = studentCollege?.slug || tenantSlug;
        if (colSlug) {
          const data = await loadTenantData(colSlug);
          setAllCourses(data.courses);
          setAllBatches(data.batches);
          setAllSessions(data.sessions);
          setAllBranches(data.branches);
          setAllProfessionals(data.professionals);
        }
        setEditModeId(studentId);
        setCurrentStep(1);
        setIsModalOpen(true);
      }
    } catch (err) {
      console.error('Failed to fetch student details for edit', err);
    }
  };

  const handleDelete = async (studentId: string) => {
    if (!isAdminRole) {
      showToast('error', 'Only Admin roles can delete student records.');
      return;
    }
    if (!window.confirm('Are you sure you want to delete this student record? This operation is irreversible.')) {
      return;
    }
    try {
      const token = localStorage.getItem('token') || '';
      const tenantSlug = getActiveTenantSlug();
      const res = await fetch(`${API_BASE}/student-master/${studentId}?tenant=${tenantSlug}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`,
          'x-tenant-slug': tenantSlug,
        },
      });
      if (res.ok) {
        setSelectedStudentIds((prev) => prev.filter((id) => id !== studentId));
        showToast('success', 'Student profile deleted successfully from database.');
        fetchStudents();
      } else {
        const json = await res.json().catch(() => ({}));
        showToast('error', json.message || 'Failed to delete student record.');
      }
    } catch (err: any) {
      console.error('Failed to delete student', err);
      showToast('error', err?.message || 'Network error while deleting student record.');
    }
  };

  const handleExecuteBulkDelete = async () => {
    if (!isAdminRole) {
      showToast('error', 'Only Admin roles can bulk delete student records.');
      return;
    }
    if (selectedStudentIds.length === 0) {
      showToast('error', 'Please select at least one student record to delete.');
      return;
    }
    setIsBulkDeleting(true);
    try {
      const token = localStorage.getItem('token') || '';
      const tenantSlug = selectedCollege === 'all' ? 'all' : getActiveTenantSlug();
      const res = await fetch(`${API_BASE}/student-master/bulk-delete?tenant=${encodeURIComponent(tenantSlug)}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
          'x-tenant-slug': tenantSlug,
        },
        body: JSON.stringify({ studentIds: selectedStudentIds }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        const deletedCnt = Number(json.deletedCount ?? selectedStudentIds.length);
        setIsDeleteConfirmOpen(false);
        setSelectedStudentIds([]);
        showToast(
          'success',
          `Deleted ${deletedCnt} student record${deletedCnt === 1 ? '' : 's'} cleanly from PostgreSQL. Ready to re-fetch from SRMS.`,
        );
        await fetchStudents();
      } else {
        showToast('error', json.message || 'Failed to bulk delete selected student records.');
      }
    } catch (err: any) {
      console.error('Failed to bulk delete students', err);
      showToast('error', err?.message || 'Network error while deleting selected student records.');
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const handleFormSubmit = async () => {
    if (!formData.declarationSigned) {
      showToast('error', 'Please check the digital declaration box in Step 6 to confirm candidate details validation.');
      return;
    }

    try {
      const token = localStorage.getItem('token') || '';
      // Use the college slug from the form's selected college or active tenant
      const formCollege = colleges.find((c) => c.id === formData.collegeId || c.code === formData.collegeId || c.colg_cd === formData.collegeId || c.slug === formData.collegeId);
      const tenantSlug = formCollege?.slug || getActiveTenantSlug();
      const url = editModeId
        ? `${API_BASE}/student-master/${editModeId}?tenant=${tenantSlug}`
        : `${API_BASE}/student-master?tenant=${tenantSlug}`;

      const method = editModeId ? 'PUT' : 'POST';

      // Sanitize payload before submitting to satisfy class-validator constraints
      const payload: any = { ...formData };
      delete payload.declarationSigned;
      delete payload.id;
      delete payload.created_at;
      delete payload.updated_at;

      // Strip NEET medical scores and rank data for non-medical / engineering / university courses
      if (!isFormMedicalCourse) {
        delete payload.neetRollNo;
        delete payload.neetScore;
        delete payload.neetPercentile;
        delete payload.neetAirRank;
        delete payload.neetScoreCardUrl;
      }

      // Convert numeric fields to numbers or delete if empty/NaN to prevent class-validator 400
      const numericFields = [
        'annualIncome', 'class10Pct', 'class12Physics', 'class12Chemistry',
        'class12Biology', 'class12English', 'class12Pct', 'neetScore',
        'neetPercentile', 'neetAirRank', 'paidFees', 'totalFees', 'githubFollowers', 'github_followers'
      ];
      numericFields.forEach((field) => {
        if (payload[field] !== undefined && payload[field] !== null && payload[field] !== '') {
          const num = Number(payload[field]);
          if (!isNaN(num)) {
            payload[field] = num;
          } else {
            delete payload[field];
          }
        } else {
          delete payload[field];
        }
      });

      // Fields that are strictly required (do not delete if empty)
      const mandatoryFields = [
        'collegeId',
        'collegeName',
        'courseId',
        'courseCode',
        'firstName',
        'lastName',
        'gender',
        'dob'
      ];

      // Delete optional fields if they are empty strings, null, or undefined so class-validator ignores them
      Object.keys(payload).forEach((key) => {
        if (!mandatoryFields.includes(key)) {
          if (payload[key] === '' || payload[key] === null || payload[key] === undefined) {
            delete payload[key];
          }
        }
      });

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
          'x-tenant-slug': tenantSlug,
        },
        body: JSON.stringify(payload),
      });

      const result = await res.json().catch(() => ({}));
      if (res.ok) {
        showToast('success', editModeId ? 'Student profile updated successfully in PostgreSQL database.' : 'Student registration completed successfully.');
        setIsModalOpen(false);
        setEditModeId(null);
        setFormData((prev) => ({
          ...prev,
          firstName: '',
          middleName: '',
          lastName: '',
          registrationNo: '',
          rollNo: '',
          mobileNumber: '',
          emailAddress: '',
          caste: '',
          aadhaarNo: '',
          panNo: '',
          passportNo: '',
          fatherName: '',
          motherName: '',
          permanentAddress1: '',
          permanentCity: '',
          permanentPincode: '',
          accountNumber: '',
          ifscCode: '',
          declarationSigned: false,
        }));
        fetchStudents();
      } else {
        const errorDetail = Array.isArray(result.message) ? result.message.join(', ') : result.message;
        showToast('error', errorDetail || 'Failed to save student profile.');
      }
    } catch (err: any) {
      console.error('Failed to submit student form', err);
      showToast('error', err?.message || 'Network error while submitting student form.');
    }
  };

  const validateStep = (step: number): boolean => {
    if (step === 1) {
      if (!formData.collegeId || !formData.courseId) {
        showToast('error', 'Please select a College and Course to continue.');
        return false;
      }
      if (!formData.sessionId || !formData.batchId) {
        showToast('error', 'Please select an Academic Session and Batch.');
        return false;
      }
    }
    if (step === 2) {
      if (!formData.firstName || !formData.lastName || !formData.mobileNumber) {
        showToast('error', 'First Name, Last Name and Mobile Number are required.');
        return false;
      }
    }
    return true;
  };

  const handleNextStep = async () => {
    if (currentStep === 1 && !formData.registrationNo) {
      await generateRegistrationNumber();
    }
    if (validateStep(currentStep)) {
      setCurrentStep((prev) => Math.min(prev + 1, 6));
    }
  };

  const handlePrevStep = () => {
    setCurrentStep((prev) => Math.max(prev - 1, 1));
  };

  const getSyncRequestHeaders = (slug: string, includeJson = false): Record<string, string> => {
    const token = typeof window !== 'undefined' ? (localStorage.getItem('token') || '') : '';
    const headers: Record<string, string> = { 'x-tenant-slug': slug };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (includeJson) headers['Content-Type'] = 'application/json';
    return headers;
  };

  const buildCurrentPayload = (
    colg = syncColgCd,
    crs = syncCourseCd,
    bat = syncBatchCd,
    br = syncBranchCd,
    sess = syncSessionCd,
    typ = syncType,
    arr = syncArrstdsts
  ) => {
    const cleanBat = bat && bat.startsWith("'") ? bat : `'${bat || '18'}'`;
    const cleanBr = br && br.startsWith("'") ? br : `'${br || '1'}'`;
    return {
      colgcd: String(colg || '1'),
      coursecd: String(crs || '1'),
      batchcd: cleanBat,
      branchcd: cleanBr,
      type: typ,
      sessioncd: String(sess || '16'),
      arrstdsts: arr || "'1'",
    };
  };

  const fetchSyncCourses = async (colgCd: string) => {
    const matchedCol = colleges.find(
      (c) => String(c.colg_cd || c.code || '').trim() === String(colgCd || '').trim(),
    );
    const slug = matchedCol?.slug || getActiveTenantSlug() || 'srms-cet-bareilly';
    try {
      const res = await fetch(`/api/srms/courses?colgcd=${colgCd}&tenant=${slug}`, {
        headers: getSyncRequestHeaders(slug),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          const seen = new Set<string>();
          const mapped: any[] = [];
          for (const c of data) {
            if (!c || c.is_active === false) continue;
            const code = String(c.course_cd || c.code || c.id || '').trim();
            const key = code.toLowerCase();
            if (!key || seen.has(key)) continue;
            seen.add(key);
            mapped.push({
              code,
              name: c.course_name || c.name || `Course ${code}`,
              colg_cd: String(c.colg_cd || colgCd),
            });
          }
          if (mapped.length > 0) {
            setSyncCoursesList(mapped);
            return mapped;
          }
        }
      }
    } catch { }
    const fallback = SRMS_STUDENT_COURSE_OPTIONS.map(c => ({ code: c.course_cd, name: c.label.replace(/^\[.*?\]\s*/, ''), colg_cd: colgCd }));
    setSyncCoursesList(fallback);
    return fallback;
  };

  const fetchSyncBatches = async (colgCd: string, courseCd: string) => {
    const slug = getActiveTenantSlug() || 'srms-cet-bareilly';
    try {
      const res = await fetch(`/api/srms/batches?colgcd=${colgCd}&coursecd=${courseCd}&tenant=${slug}`, {
        headers: getSyncRequestHeaders(slug),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          const mapped = data.map((b: any) => {
            const rawCd = String(b.batch_cd ?? b.code ?? b.curr_bat_Cd ?? '18');
            const cleanCd = rawCd.replace(/'/g, '');
            const year = b.batch_name || b.year || b.name || cleanCd;
            return {
              batch_cd: `'${cleanCd}'`,
              raw_cd: cleanCd,
              year: String(year),
              label: `Batch ${year} (Code '${cleanCd}')`,
            };
          }).sort((a: any, b: any) => (Number(b.year) || 0) - (Number(a.year) || 0));
          setSyncBatchesList(mapped);
          return mapped;
        }
      }
    } catch { }

    let fallback: any[] = [];
    if (courseCd === '13') {
      fallback = [
        { batch_cd: "'2'", raw_cd: '2', year: '2025', label: "Batch 2025 (Code '2')" },
        { batch_cd: "'1'", raw_cd: '1', year: '2024', label: "Batch 2024 (Code '1')" },
        { batch_cd: "'3'", raw_cd: '3', year: '2026', label: "Batch 2026 (Code '3')" },
      ];
    } else {
      fallback = SRMS_STUDENT_BATCH_OPTIONS.map(b => ({
        batch_cd: b.batch_cd.startsWith("'") ? b.batch_cd : `'${b.batch_cd}'`,
        raw_cd: b.batch_cd.replace(/'/g, ''),
        year: b.label.match(/\d{4}/)?.[0] || '2025',
        label: b.label,
      }));
    }
    setSyncBatchesList(fallback);
    return fallback;
  };

  const fetchSyncBranches = async (colgCd: string, courseCd: string) => {
    const slug = getActiveTenantSlug() || 'srms-cet-bareilly';
    try {
      const res = await fetch(`/api/srms/branches?colgcd=${colgCd}&coursecd=${courseCd}&tenant=${slug}`, {
        headers: getSyncRequestHeaders(slug),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          const mapped = data.map((b: any) => {
            const rawCd = String(b.branch_cd ?? b.code ?? '1');
            const cleanCd = rawCd.replace(/'/g, '');
            const name = (b.branch_name || b.name || '').trim();
            const validName = (name && name !== '-' && name !== 'null') ? name : `Branch ${cleanCd}`;
            return {
              branch_cd: `'${cleanCd}'`,
              raw_cd: cleanCd,
              name: validName,
              label: `${validName} (Code '${cleanCd}')`,
            };
          });
          setSyncBranchesList(mapped);
          return mapped;
        }
      }
    } catch { }

    const fallback = SRMS_STUDENT_BRANCH_OPTIONS.map(b => ({
      branch_cd: b.branch_cd.startsWith("'") ? b.branch_cd : `'${b.branch_cd}'`,
      raw_cd: b.branch_cd.replace(/'/g, ''),
      name: b.label,
      label: b.label,
    }));
    setSyncBranchesList(fallback);
    return fallback;
  };

  const fetchSyncSessions = async (colgCd: string) => {
    const slug = getActiveTenantSlug() || 'srms-cet-bareilly';
    try {
      const res = await fetch(`/api/srms/sessions?colgcd=${colgCd}&tenant=${slug}`, {
        headers: getSyncRequestHeaders(slug),
      });
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);
        if (list.length > 0) {
          const mapped = list.map((s: any) => {
            const code = String(s.session_cd || s.code || s.id || '16').replace(/'/g, '').trim();
            const labelName = String(s.session_name || s.name || `Session ${code}`).trim();
            return {
              session_cd: code,
              label: labelName.includes('Code') ? labelName : `${labelName} (Code ${code})`,
            };
          });
          setSyncSessionsList(mapped);
          return mapped;
        }
      }
    } catch { }
    setSyncSessionsList(SRMS_STUDENT_SESSION_OPTIONS);
    return SRMS_STUDENT_SESSION_OPTIONS;
  };

  const handleOpenSyncModal = async () => {
    setIsSyncModalOpen(true);
    setSyncResult(null);
    setLoadingSyncMetadata(true);
    setSyncArrstdsts("'1'");

    try {
      const currentColg = syncColgCd || '1';
      const [courses, sessions] = await Promise.all([
        fetchSyncCourses(currentColg),
        fetchSyncSessions(currentColg),
      ]);
      const currentCrs = courses.find((c: any) => c.code === syncCourseCd)?.code || courses[0]?.code || '1';
      const currentSess = sessions.find((s: any) => s.session_cd === syncSessionCd)?.session_cd || sessions[0]?.session_cd || '16';
      setSyncCourseCd(currentCrs);
      setSyncSessionCd(currentSess);

      const [batches, branches] = await Promise.all([
        fetchSyncBatches(currentColg, currentCrs),
        fetchSyncBranches(currentColg, currentCrs),
      ]);

      const currentBat = batches.find(b => b.year === '2025')?.batch_cd || batches[0]?.batch_cd || "'18'";
      const currentBr = branches[0]?.branch_cd || "'1'";
      setSyncBatchCd(currentBat);
      setSyncBranchCd(currentBr);

      const payloadObj = buildCurrentPayload(currentColg, currentCrs, currentBat, currentBr, currentSess, syncType, "'1'");
      setCustomPayloadText(JSON.stringify(payloadObj, null, 2));
    } finally {
      setLoadingSyncMetadata(false);
    }
  };

  const handleSyncCollegeChange = async (newColg: string) => {
    setSyncColgCd(newColg);
    setLoadingSyncMetadata(true);
    setSyncArrstdsts("'1'");
    try {
      const [courses, sessions] = await Promise.all([
        fetchSyncCourses(newColg),
        fetchSyncSessions(newColg),
      ]);
      const firstCrs = courses[0]?.code || '1';
      const firstSess = sessions.find((s: any) => s.session_cd === syncSessionCd)?.session_cd || sessions[0]?.session_cd || '16';
      setSyncCourseCd(firstCrs);
      setSyncSessionCd(firstSess);

      const [batches, branches] = await Promise.all([
        fetchSyncBatches(newColg, firstCrs),
        fetchSyncBranches(newColg, firstCrs),
      ]);

      const defaultBat = batches.find(b => b.year === '2025')?.batch_cd || batches[0]?.batch_cd || "'18'";
      const defaultBr = branches[0]?.branch_cd || "'1'";
      setSyncBatchCd(defaultBat);
      setSyncBranchCd(defaultBr);

      const payload = buildCurrentPayload(newColg, firstCrs, defaultBat, defaultBr, firstSess, syncType, "'1'");
      setCustomPayloadText(JSON.stringify(payload, null, 2));
    } finally {
      setLoadingSyncMetadata(false);
    }
  };

  const handleSyncCourseChange = async (newCrs: string) => {
    setSyncCourseCd(newCrs);
    setLoadingSyncMetadata(true);
    setSyncArrstdsts("'1'");
    try {
      const [batches, branches] = await Promise.all([
        fetchSyncBatches(syncColgCd, newCrs),
        fetchSyncBranches(syncColgCd, newCrs),
      ]);

      const defaultBat = batches.find(b => b.year === '2025')?.batch_cd || batches[0]?.batch_cd || "'18'";
      const defaultBr = branches[0]?.branch_cd || "'1'";
      setSyncBatchCd(defaultBat);
      setSyncBranchCd(defaultBr);

      const payload = buildCurrentPayload(syncColgCd, newCrs, defaultBat, defaultBr, syncSessionCd, syncType, "'1'");
      setCustomPayloadText(JSON.stringify(payload, null, 2));
    } finally {
      setLoadingSyncMetadata(false);
    }
  };

  const handleSyncBatchChange = (newBat: string) => {
    setSyncBatchCd(newBat);
    const payload = buildCurrentPayload(syncColgCd, syncCourseCd, newBat, syncBranchCd, syncSessionCd, syncType, "'1'");
    setCustomPayloadText(JSON.stringify(payload, null, 2));
  };

  const handleSyncBranchChange = (newBr: string) => {
    setSyncBranchCd(newBr);
    const payload = buildCurrentPayload(syncColgCd, syncCourseCd, syncBatchCd, newBr, syncSessionCd, syncType, "'1'");
    setCustomPayloadText(JSON.stringify(payload, null, 2));
  };

  const handleSyncSessionChange = (newSess: string) => {
    setSyncSessionCd(newSess);
    const payload = buildCurrentPayload(syncColgCd, syncCourseCd, syncBatchCd, syncBranchCd, newSess, syncType, "'1'");
    setCustomPayloadText(JSON.stringify(payload, null, 2));
  };

  const handleExecuteStudentSync = async () => {
    setSyncing(true);
    setSyncResult(null);
    try {
      const activeCollege = colleges.find(c => c.code === syncColgCd || c.colg_cd === syncColgCd || c.id === syncColgCd);
      const tenantSlug = activeCollege?.slug || getActiveTenantSlug() || 'srms-cet-bareilly';

      let parsedPayload: any = null;
      if (isEditingEndpoint && customPayloadText.trim()) {
        try {
          parsedPayload = JSON.parse(customPayloadText);
        } catch (e: any) {
          alert('Invalid JSON syntax in custom payload. Please check your JSON format.');
          setSyncing(false);
          return;
        }
      } else {
        parsedPayload = buildCurrentPayload(syncColgCd, syncCourseCd, syncBatchCd, syncBranchCd, syncSessionCd, syncType, "'1'");
      }
      parsedPayload.arrstdsts = "'1'";

      const res = await fetch('/api/srms/students/sync', {
        method: 'POST',
        headers: getSyncRequestHeaders(tenantSlug, true),
        body: JSON.stringify({
          endpointUrl: syncEndpointUrl,
          customPayload: parsedPayload,
          colgcd: parsedPayload.colgcd || syncColgCd,
          coursecd: parsedPayload.coursecd || syncCourseCd,
          batchcd: parsedPayload.batchcd || syncBatchCd,
          branchcd: parsedPayload.branchcd || syncBranchCd,
          sessioncd: parsedPayload.sessioncd || syncSessionCd,
          type: parsedPayload.type || syncType,
          arrstdsts: "'1'",
          tenant: tenantSlug,
        }),
      });

      const json = await res.json();
      if (json.success && json.count > 0) {
        setSyncResult({
          success: true,
          count: json.count || 0,
          message: json.message || `Successfully synchronized ${json.count || 0} student records into PostgreSQL.`,
          data: json.data || [],
        });

        // Automatically align main table filters to the synced cohort (course-scoped)
        const targetColg = String(parsedPayload.colgcd || syncColgCd || '1').replace(/'/g, '').trim();
        const targetCrs = String(parsedPayload.coursecd || syncCourseCd || 'all').replace(/'/g, '').trim();
        const rawBat = String(parsedPayload.batchcd || syncBatchCd || '').replace(/'/g, '').trim();
        const rawBr = String(parsedPayload.branchcd || syncBranchCd || '').replace(/'/g, '').trim();
        const matchedBat = filterBatches.find(
          (b) => (!b.course_cd || String(b.course_cd) === targetCrs) && (String(b.batch_cd || b.code || '') === rawBat || String(b.year || '') === rawBat),
        ) || filterBatches.find((b) => String(b.batch_cd || b.code || '') === rawBat || String(b.year || '') === rawBat);
        const matchedBr = filterBranches.find(
          (b) => (!b.course_cd || String(b.course_cd) === targetCrs) && String(b.branch_cd || b.code || '') === rawBr,
        ) || filterBranches.find((b) => String(b.branch_cd || b.code || '') === rawBr);
        const targetBat = rawBat ? (matchedBat ? (matchedBat.batch_cd || matchedBat.code || rawBat) : rawBat) : 'all';
        const targetBr = rawBr ? (matchedBr ? (matchedBr.branch_cd || matchedBr.code || rawBr) : rawBr) : 'all';
        const targetStatus: 'active' | 'inactive' | 'all' = 'active';

        setSelectedCollege(targetColg);
        setSelectedCourse(targetCrs || 'all');
        setSelectedBatch(targetBat);
        setSelectedBranch(targetBr);
        setSelectedSession('all');
        setSelectedResidency('all');
        setSelectedGroup('all');
        setSelectedProfessionalFilter('all');
        setSelectedStatus(targetStatus);
        setSearchQuery('');
        setCurrentPage(1);

        await fetchStudents({
          overrideTenant: tenantSlug,
          collegeId: targetColg,
          courseId: targetCrs || 'all',
          batchId: targetBat,
          branchId: targetBr,
          sessionId: 'all',
          status: targetStatus,
          search: '',
        });
      } else if (json.success && json.count === 0) {
        setSyncResult({
          success: false,
          count: 0,
          message: json.message || 'No student records returned from SRMS ERP portal for this academic program.',
        });
      } else {
        setSyncResult({
          success: false,
          count: 0,
          message: json.error || json.message || 'Error occurred while syncing students from SRMS portal.',
        });
      }
    } catch (err: any) {
      setSyncResult({
        success: false,
        count: 0,
        message: err.message || 'Network error while attempting to sync students.',
      });
    } finally {
      setSyncing(false);
    }
  };

  // Download official Excel/CSV Sample Template for Student Bulk Import
  const handleDownloadStudentSampleFormat = async () => {
    const slug = getActiveTenantSlug() || 'college';
    try {
      const token = localStorage.getItem('token') || '';
      const res = await fetch(`${API_BASE}/student-master/import-template?tenant=${slug}`, {
        headers: { 'Authorization': `Bearer ${token}` },
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `student_import_template_${slug}.xlsx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        return;
      }
    } catch (err) {
      console.warn('Backend xlsx template download fallback to CSV:', err);
    }

    const headers = [
      'registration_no',
      'roll_no',
      'first_name',
      'middle_name',
      'last_name',
      'email',
      'phone',
      'gender',
      'dob',
      'blood_group',
      'college_code',
      'course_code',
      'branch_code',
      'batch_year',
      'residency_type',
      'father_name',
      'father_mobile',
      'mother_name',
      'permanent_address',
      'city',
      'state',
      'pincode',
    ];

    const currentCourse = allCourses[0]?.course_cd || allCourses[0]?.code || '1';
    const currentBranch = allBranches[0]?.branch_cd || allBranches[0]?.code || '1';
    const currentBatch = allBatches[0]?.batch_cd || allBatches[0]?.year || '2025';

    const sampleRows = [
      [
        '20250001',
        '25001',
        'Aarav',
        'Kumar',
        'Sharma',
        `aarav.sharma@${slug}.mederp.app`,
        '9876543210',
        'Male',
        '2004-05-15',
        'B+',
        importTargetCollege || '1',
        currentCourse,
        currentBranch,
        String(currentBatch),
        'Day Scholar',
        'Rajesh Sharma',
        '9876543219',
        'Sunita Sharma',
        '123 University Campus Road',
        'City',
        'State',
        '110001',
      ],
      [
        '20250002',
        '25002',
        'Ananya',
        '',
        'Verma',
        `ananya.verma@${slug}.mederp.app`,
        '9876543211',
        'Female',
        '2005-02-20',
        'O+',
        importTargetCollege || '1',
        currentCourse,
        currentBranch,
        String(currentBatch),
        'Hosteller',
        'Sanjay Verma',
        '9876543218',
        'Meena Verma',
        '45 Central Avenue',
        'City',
        'State',
        '110002',
      ],
    ];

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [
        headers.join(','),
        ...sampleRows.map((e) =>
          e.map((cell) => `"${String(cell || '').replace(/"/g, '""')}"`).join(',')
        ),
      ].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Student_Bulk_Import_${slug}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Robust CSV parser supporting quotes, commas, and multiline values
  const parseCSVText = (text: string): string[][] => {
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentCell = '';
    let insideQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const nextChar = text[i + 1];

      if (char === '"') {
        if (insideQuotes && nextChar === '"') {
          currentCell += '"';
          i++;
        } else {
          insideQuotes = !insideQuotes;
        }
      } else if (char === ',' && !insideQuotes) {
        currentRow.push(currentCell.trim());
        currentCell = '';
      } else if ((char === '\r' || char === '\n') && !insideQuotes) {
        if (char === '\r' && nextChar === '\n') i++;
        currentRow.push(currentCell.trim());
        if (currentRow.some((c) => c !== '')) {
          rows.push(currentRow);
        }
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += char;
      }
    }
    if (currentCell || currentRow.length > 0) {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c !== '')) {
        rows.push(currentRow);
      }
    }
    return rows;
  };

  // Handle uploaded spreadsheet file
  const handleStudentFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportFileName(file.name);
    setImportResult(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const rawRows = parseCSVText(text);

        if (rawRows.length < 2) {
          alert('File contains no data rows. Header row + at least 1 record required.');
          return;
        }

        const rawHeaders = rawRows[0].map((h) => h.toLowerCase().trim().replace(/[\s_-]+/g, ''));
        const dataRows = rawRows.slice(1);

        const getIdx = (...keys: string[]) => {
          for (const k of keys) {
            const normalized = k.toLowerCase().replace(/[\s_-]+/g, '');
            const idx = rawHeaders.findIndex((h) => h === normalized || h.includes(normalized));
            if (idx !== -1) return idx;
          }
          return -1;
        };

        const regNoIdx = getIdx('registrationno', 'regno', 'registration_no', 'reg_no', 'enrollmentno');
        const rollNoIdx = getIdx('rollno', 'roll_no', 'rollnumber', 'roll');
        const firstNameIdx = getIdx('firstname', 'first_name', 'fname');
        const middleNameIdx = getIdx('middlename', 'middle_name', 'mname');
        const lastNameIdx = getIdx('lastname', 'last_name', 'lname', 'surname');
        const nameIdx = getIdx('name', 'studentname', 'fullname');
        const emailIdx = getIdx('email', 'emailaddress', 'mail');
        const phoneIdx = getIdx('phone', 'mobile', 'mobilenumber', 'contact');
        const genderIdx = getIdx('gender', 'sex');
        const dobIdx = getIdx('dob', 'dateofbirth', 'birthdate');
        const bloodGroupIdx = getIdx('bloodgroup', 'blood_group', 'bg');
        const collegeIdx = getIdx('collegecode', 'college_code', 'collegeid', 'colgcd');
        const courseIdx = getIdx('coursecode', 'course_code', 'courseid', 'coursecd');
        const branchIdx = getIdx('branchcode', 'branch_code', 'branchid', 'branchcd');
        const batchIdx = getIdx('batchyear', 'batch_year', 'batchcode', 'batch_code', 'batchcd');
        const residencyIdx = getIdx('residencytype', 'residency_type', 'residency');
        const fatherNameIdx = getIdx('fathername', 'father_name', 'father');
        const fatherMobileIdx = getIdx('fathermobile', 'father_mobile');
        const motherNameIdx = getIdx('mothername', 'mother_name', 'mother');
        const addressIdx = getIdx('permanentaddress', 'permanent_address', 'address');
        const cityIdx = getIdx('city', 'permanentcity');
        const stateIdx = getIdx('state', 'permanentstate');
        const pincodeIdx = getIdx('pincode', 'permanentpincode', 'pin');

        const parsed = dataRows.map((r, i) => {
          const regNo = regNoIdx !== -1 ? r[regNoIdx] || '' : '';
          const rollNo = rollNoIdx !== -1 ? r[rollNoIdx] || '' : '';
          const firstName = firstNameIdx !== -1 ? r[firstNameIdx] || '' : '';
          const middleName = middleNameIdx !== -1 ? r[middleNameIdx] || '' : '';
          const lastName = lastNameIdx !== -1 ? r[lastNameIdx] || '' : '';
          let name = nameIdx !== -1 ? r[nameIdx] || '' : '';
          if (!name && (firstName || lastName)) {
            name = `${firstName} ${middleName ? middleName + ' ' : ''}${lastName}`.trim();
          }

          const email = emailIdx !== -1 ? r[emailIdx] || '' : '';
          const phone = phoneIdx !== -1 ? r[phoneIdx] || '' : '';
          const gender = genderIdx !== -1 ? r[genderIdx] || 'Male' : 'Male';
          const dob = dobIdx !== -1 ? r[dobIdx] || '' : '';
          const bloodGroup = bloodGroupIdx !== -1 ? r[bloodGroupIdx] || '' : '';
          const collegeCode = collegeIdx !== -1 && r[collegeIdx] ? r[collegeIdx] : importTargetCollege;
          const courseCode = courseIdx !== -1 && r[courseIdx] ? r[courseIdx] : importTargetCourse;
          const branchCode = branchIdx !== -1 && r[branchIdx] ? r[branchIdx] : importTargetBranch;
          const batchCode = batchIdx !== -1 && r[batchIdx] ? r[batchIdx] : importTargetBatch;
          const residencyType = residencyIdx !== -1 && r[residencyIdx] ? r[residencyIdx] : 'Day Scholar';
          const fatherName = fatherNameIdx !== -1 ? r[fatherNameIdx] || '' : '';
          const fatherMobile = fatherMobileIdx !== -1 ? r[fatherMobileIdx] || '' : '';
          const motherName = motherNameIdx !== -1 ? r[motherNameIdx] || '' : '';
          const permanentAddress = addressIdx !== -1 ? r[addressIdx] || '' : '';
          const city = cityIdx !== -1 ? r[cityIdx] || '' : '';
          const state = stateIdx !== -1 ? r[stateIdx] || '' : '';
          const pincode = pincodeIdx !== -1 ? r[pincodeIdx] || '' : '';

          const isValid = Boolean(name || firstName || rollNo || regNo);

          return {
            rowNum: i + 1,
            registrationNo: regNo,
            rollNo,
            firstName: firstName || (name ? name.split(' ')[0] : `Student`),
            middleName,
            lastName: lastName || (name ? name.split(' ').slice(1).join(' ') : `${i + 1}`),
            name: name || `${firstName} ${lastName}`.trim() || `Student ${i + 1}`,
            emailAddress: email || (regNo ? `${regNo.toLowerCase()}@srms.ac.in` : ''),
            mobileNumber: phone,
            gender,
            dob: dob || '2004-01-01',
            bloodGroup,
            collegeId: collegeCode,
            courseId: courseCode,
            courseCode,
            branchId: branchCode,
            batchId: batchCode,
            batchCode,
            residencyType,
            fatherName,
            fatherMobile,
            motherName,
            permanentAddress1: permanentAddress,
            permanentCity: city,
            permanentState: state,
            permanentPincode: pincode,
            isValid,
          };
        });

        setImportParsedRows(parsed);
      } catch (err) {
        console.error('Failed to parse spreadsheet file', err);
        alert('Could not parse the uploaded file. Please verify CSV formatting.');
      }
    };
    reader.readAsText(file);
  };

  // Submit Bulk Student Records to Backend PostgreSQL API
  const handleExecuteBulkStudentImport = async () => {
    if (!importParsedRows.length) {
      alert('Please upload a file with student rows first.');
      return;
    }

    setImportingBulk(true);
    setImportResult(null);

    try {
      const token = localStorage.getItem('token') || '';
      const targetColObj = colleges.find((c) => c.code === importTargetCollege || c.colg_cd === importTargetCollege || c.slug === importTargetCollege || c.id === importTargetCollege);
      const tenantSlug = targetColObj?.slug || getActiveTenantSlug() || 'srms-cet-bareilly';

      const payload = {
        students: importParsedRows.map((r) => ({
          collegeId: targetColObj?.code || importTargetCollege,
          collegeName: targetColObj?.name || 'SRMS CET Bareilly',
          courseId: r.courseId || importTargetCourse,
          courseCode: r.courseCode || importTargetCourse,
          branchId: r.branchId || importTargetBranch,
          batchId: r.batchId || importTargetBatch,
          batchCode: r.batchCode || importTargetBatch,
          residencyType: r.residencyType || 'Day Scholar',
          registrationNo: r.registrationNo || undefined,
          rollNo: r.rollNo || undefined,
          firstName: r.firstName,
          middleName: r.middleName || undefined,
          lastName: r.lastName,
          name: r.name,
          emailAddress: r.emailAddress,
          mobileNumber: r.mobileNumber,
          gender: r.gender,
          dob: r.dob,
          bloodGroup: r.bloodGroup || undefined,
          fatherName: r.fatherName || undefined,
          fatherMobile: r.fatherMobile || undefined,
          motherName: r.motherName || undefined,
          permanentAddress1: r.permanentAddress1 || undefined,
          permanentCity: r.permanentCity || undefined,
          permanentState: r.permanentState || undefined,
          permanentPincode: r.permanentPincode || undefined,
        })),
      };

      const res = await fetch(`${API_BASE}/student-master/bulk?tenant=${tenantSlug}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (res.ok) {
        setImportResult({
          success: true,
          total: json.total || importParsedRows.length,
          createdCount: json.createdCount || json.created?.length || 0,
          updatedCount: json.updatedCount || 0,
          failedCount: json.failedCount || json.failed?.length || 0,
          failed: json.failed || [],
        });
        fetchStudents();
      } else {
        alert(json.message || 'Failed to import student records.');
      }
    } catch (err: any) {
      console.error('Bulk import error', err);
      alert(`Network error during bulk import: ${err.message}`);
    } finally {
      setImportingBulk(false);
    }
  };

  const handleBulkLink = async () => {
    if (selectedStudentIds.length === 0) {
      alert('Please select at least one student from the table.');
      return;
    }
    if (!targetProfessionalId) {
      alert('Please select a target Professional Phase to link and promote.');
      return;
    }
    const prof = allProfessionals.find(p => p.id === targetProfessionalId);
    if (!prof) {
      alert('Target professional phase not found.');
      return;
    }
    const tenantSlug = getActiveTenantSlug();
    setIsLinking(true);
    try {
      const token = localStorage.getItem('token') || '';
      const res = await fetch(`${API_BASE}/student-master/bulk-link-phase?tenant=${tenantSlug}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          studentIds: selectedStudentIds,
          professionalId: prof.id,
          professionalPhase: prof.name,
          batchId: selectedBatch !== 'all' ? selectedBatch : undefined,
          academicYear: new Date().getFullYear().toString(),
        }),
      });
      const result = await res.json();
      if (res.ok) {
        alert(`Successfully linked & promoted ${selectedStudentIds.length} students to "${prof.name}" in PostgreSQL!`);
        setSelectedStudentIds([]);
        fetchStudents();
      } else {
        alert(`Promotion failed: ${result.message || 'Server error'}`);
      }
    } catch (err) {
      console.error('Error during bulk linking:', err);
      alert('Network error occurred.');
    } finally {
      setIsLinking(false);
    }
  };

  const handleBulkLinkGroup = async () => {
    if (selectedStudentIds.length === 0) {
      alert('Please select at least one student from the table.');
      return;
    }
    if (!targetGroupId) {
      alert('Please select an Academic Group (e.g. Group A, Group B) to assign.');
      return;
    }
    const grp = allGroups.find((g) => g.id === targetGroupId);
    if (!grp) {
      alert('Target academic group not found.');
      return;
    }
    const tenantSlug = getActiveTenantSlug();
    setIsGroupLinking(true);
    try {
      const token = localStorage.getItem('token') || '';
      const res = await fetch(`${API_BASE}/student-master/bulk-link-group?tenant=${tenantSlug}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          studentIds: selectedStudentIds,
          groupId: grp.id,
          groupCode: grp.code,
          groupName: grp.name,
          batchId: selectedBatch !== 'all' ? selectedBatch : undefined,
        }),
      });
      const result = await res.json();
      if (res.ok) {
        alert(`Successfully assigned ${selectedStudentIds.length} students to "Group ${grp.code} (${grp.name})"!`);
        setSelectedStudentIds([]);
        fetchStudents();
      } else {
        alert(result.message || 'Failed to assign students to group.');
      }
    } catch (err) {
      console.error('Failed to link group', err);
      alert('Network error while linking group.');
    } finally {
      setIsGroupLinking(false);
    }
  };

  const filteredStudents = useMemo(() => {
    return students.filter((st) => {
      // 1. Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesQ =
          (st.name || '').toLowerCase().includes(q) ||
          (st.rollno || '').toLowerCase().includes(q) ||
          (st.registration_no || '').toLowerCase().includes(q);
        if (!matchesQ) return false;
      }

      // 2. Course Filter
      if (selectedCourse !== 'all') {
        const crsObj = filterCourses.find((c) => c.id === selectedCourse || c.course_cd === selectedCourse || c.code === selectedCourse);
        const matchCode = (crsObj?.code || crsObj?.course_cd || selectedCourse || '').toLowerCase();
        const matchName = (crsObj?.name || '').toLowerCase();
        const stCourse = (st.course_code || '').toLowerCase();
        const stCourseCd = String((st as any).course_cd || '').toLowerCase();
        const isMatch = (
          (matchCode && (stCourse.includes(matchCode) || stCourseCd === matchCode)) ||
          (matchName && (matchName.includes(stCourse) || stCourse.includes(matchName))) ||
          st.course_code === selectedCourse ||
          st.course_code === crsObj?.code ||
          stCourseCd === selectedCourse
        );
        if (!isMatch) {
          return false;
        }
      }

      // 3. Batch Filter (course-scoped)
      if (selectedBatch !== 'all') {
        const batObj = filterBatches.find(
          (b) =>
            (selectedCourse === 'all' || !b.course_cd || String(b.course_cd) === String(selectedCourse)) &&
            (b.id === selectedBatch || b.batch_cd === selectedBatch || b.code === selectedBatch || String(b.year) === selectedBatch),
        ) || filterBatches.find((b) => b.id === selectedBatch || b.batch_cd === selectedBatch || b.code === selectedBatch || String(b.year) === selectedBatch);
        const matchBatCode = (batObj?.batch_cd || batObj?.code || selectedBatch || '').toLowerCase();
        const matchBatYear = String(batObj?.year || '');
        const stBatch = (st.batch_code || '').toLowerCase();
        const stBatchCd = String((st as any).batch_cd || '').toLowerCase();
        const stBatchId = String(st.batch_id || '').toLowerCase();
        const isNumericBat = /^\d{1,2}$/.test(matchBatCode);
        const isBatchMatch = (
          (matchBatCode && (stBatch === matchBatCode || stBatchCd === matchBatCode || stBatchId === matchBatCode || (!isNumericBat && stBatch.includes(matchBatCode)))) ||
          (matchBatYear && (stBatch.includes(matchBatYear) || stBatchCd === matchBatYear || stBatchId === matchBatYear)) ||
          st.batch_code === selectedBatch ||
          st.batch_id === selectedBatch ||
          stBatchCd === selectedBatch
        );
        if (!isBatchMatch) {
          return false;
        }
      }

      // 4. Branch Filter (course-scoped)
      if (selectedBranch !== 'all') {
        const brObj = filterBranches.find(
          (b) =>
            (selectedCourse === 'all' || !b.course_cd || String(b.course_cd) === String(selectedCourse)) &&
            (b.id === selectedBranch || b.branch_cd === selectedBranch || b.code === selectedBranch),
        ) || filterBranches.find((b) => b.id === selectedBranch || b.branch_cd === selectedBranch || b.code === selectedBranch);
        const matchBrCode = (brObj?.branch_cd || brObj?.code || selectedBranch || '').toLowerCase();
        const matchBrName = (brObj?.name || '').toLowerCase();
        const stBranch = (st.branch_code || '').toLowerCase();
        const stBranchName = String((st as any).branch_name || '').toLowerCase();
        const stBranchId = String(st.branch_id || '').toLowerCase();
        const isValidStBranch = Boolean(stBranch && stBranch !== '-');
        const isNumericBr = /^\d+$/.test(matchBrCode);
        const isBranchMatch = (
          (matchBrCode && (stBranchId === matchBrCode || (isValidStBranch && (stBranch === matchBrCode || (!isNumericBr && (stBranch.includes(matchBrCode) || matchBrCode.includes(stBranch))))))) ||
          (matchBrName && isValidStBranch && (matchBrName.includes(stBranch) || matchBrName.includes(stBranchName) || (!isNumericBr && stBranchName.includes(matchBrCode)))) ||
          st.branch_code === selectedBranch ||
          stBranchId === selectedBranch
        );
        if (!isBranchMatch) {
          return false;
        }
      }

      // 5. Session Filter
      if (selectedSession !== 'all') {
        const sessObj = filterSessions.find((s) => s.id === selectedSession);
        const matchSess = (sessObj?.name || '').toLowerCase();
        const stSess = (st.academic_session || '').toLowerCase();
        if (matchSess && !stSess.includes(matchSess) && st.academic_session !== selectedSession) {
          return false;
        }
      }

      // 6. Residency Filter
      if (selectedResidency !== 'all' && st.residency_type !== selectedResidency) {
        return false;
      }

      // 7. Group Filter
      if (selectedGroup !== 'all' && st.group_id !== selectedGroup && st.group_code !== selectedGroup) {
        return false;
      }

      // 8. Prof Phase Filter
      if (selectedProfessionalFilter !== 'all') {
        const stPhase = (st.professional_phase || '').toLowerCase();
        const filterPhase = selectedProfessionalFilter.toLowerCase();
        if (!stPhase.includes(filterPhase)) {
          return false;
        }
      }

      // 9. Linked Only
      if (linkedOnly && (!st.professional_phase || !st.professional_id)) {
        return false;
      }

      // 10. Status Filter
      if (selectedStatus === 'active' && st.is_active === false) {
        return false;
      }
      if (selectedStatus === 'inactive' && st.is_active !== false) {
        return false;
      }

      return true;
    });
  }, [
    students,
    searchQuery,
    selectedCourse,
    selectedBatch,
    selectedBranch,
    selectedSession,
    selectedResidency,
    selectedGroup,
    selectedProfessionalFilter,
    linkedOnly,
    selectedStatus,
    filterCourses,
    filterBatches,
    filterBranches,
    filterSessions,
  ]);

  const totalItems = filteredStudents.length;
  const totalPages = Math.ceil(totalItems / ITEMS_PER_PAGE) || 1;
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const paginatedStudents = filteredStudents.slice(startIndex, startIndex + ITEMS_PER_PAGE);

  return (
    <div className="flex min-h-screen bg-slate-100 dark:bg-[#0F172A] text-slate-800 dark:text-slate-100 font-sans transition-colors duration-200 overflow-x-clip">
      <Sidebar role="admin" />
      <main className="flex-1 min-w-0 max-w-full overflow-x-hidden pb-10">
        <Header title="Student Directory & Enrolled Records" />

        {/* Alert Toast Notification */}
        {toast && (
          <div className="w-full max-w-full px-3 sm:px-6 lg:px-8 mt-4">
            <div className={`p-4 rounded-2xl text-xs font-bold flex items-center justify-between border shadow-sm ${toast.type === 'success' ? 'bg-[#E6F9F3] text-[#00C48C] border-[#00C48C]/30' : 'bg-[#FEECEB] text-[#F04438] border-[#F04438]/30'
              }`}>
              <span>{toast.type === 'success' ? '✅' : '⚠️'} {toast.message}</span>
              <button onClick={() => setToast(null)} className="text-[#7B8794] hover:text-[#1B1E28] font-black">✕</button>
            </div>
          </div>
        )}

        <div className="w-full max-w-full px-3 sm:px-6 lg:px-8 mt-4 sm:mt-6">
          {/* Filtering Console */}
          <div className="p-3.5 sm:p-5 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 space-y-1 shadow-md hover:shadow-lg transition-all mb-6 sm:mb-8">
            <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--color-ink-500)] mb-3 sm:mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <span>Search & Query Console</span>
              <span className="text-[10px] font-bold text-[var(--color-primary-700)] normal-case">
                Showing {filteredStudents.length} of {students.length} Total Loaded Students
              </span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-3">
              {/* 1. Search Query */}
              <div>
                <label className="block text-[10px] font-bold text-[var(--color-ink-500)] uppercase tracking-wider mb-1.5">Search Query</label>
                <input
                  type="text"
                  placeholder="Name, Reg, Roll..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="premium-input w-full !h-8 !py-1 !px-2.5 !text-[11px]"
                />
              </div>

              {/* 2. College */}
              <div>
                <label className="block text-[10px] font-bold text-[var(--color-ink-500)] uppercase tracking-wider mb-1.5 flex items-center justify-between">
                  <span>College</span>
                </label>
                <select
                  value={selectedCollege}
                  onChange={(e) => handleFilterCollegeChange(e.target.value)}
                  className="premium-input w-full !h-8 !py-1 !px-2.5 !text-[11px] font-bold cursor-pointer"
                >
                  <option value="all">All Colleges</option>
                  {colleges.map((c) => {
                    const val = c.code || c.colg_cd || c.slug || c.id;
                    return (
                      <option key={c.id || val} value={val}>[#{c.code || c.colg_cd || '1'}] {c.name}</option>
                    );
                  })}
                </select>
              </div>

              {/* 3. Course */}
              <div>
                <label className="block text-[10px] font-bold text-[var(--color-ink-500)] uppercase tracking-wider mb-1.5">Course</label>
                <select
                  value={selectedCourse}
                  onChange={(e) => handleFilterCourseChange(e.target.value)}
                  disabled={selectedCollege === 'all'}
                  className="premium-input w-full disabled:opacity-50 !h-8 !py-1 !px-2.5 !text-[11px] font-bold"
                >
                  <option value="all">All Courses ({filterCourses.length})</option>
                  {filterCourses.map((c) => {
                    const val = c.course_cd || c.code;
                    return (
                      <option key={c.id || val} value={val}>[#{val}] {c.name}</option>
                    );
                  })}
                </select>
              </div>

              {/* 4. Branch / Dept */}
              <div>
                <label className="block text-[10px] font-bold text-[var(--color-ink-500)] uppercase tracking-wider mb-1.5">Branch / Dept</label>
                <select
                  value={selectedBranch}
                  onChange={(e) => handleFilterBranchChange(e.target.value)}
                  disabled={selectedCollege === 'all' || selectedCourse === 'all'}
                  className="premium-input w-full disabled:opacity-50 !h-8 !py-1 !px-2.5 !text-[11px]"
                >
                  <option value="all">
                    {selectedCourse === 'all' ? 'Select Course First' : `All Branches (${displayedFilterBranches.length})`}
                  </option>
                  {displayedFilterBranches.map((b) => {
                    const val = b.branch_cd || b.code;
                    return (
                      <option key={`${b.id}_${val}`} value={val}>[#{val}] {b.name}</option>
                    );
                  })}
                </select>
              </div>

              {/* 5. Batch */}
              <div>
                <label className="block text-[10px] font-bold text-[var(--color-ink-500)] uppercase tracking-wider mb-1.5">Batch</label>
                <select
                  value={selectedBatch}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedBatch(val);
                    fetchStudents({ batchId: val });
                  }}
                  disabled={selectedCollege === 'all' || selectedCourse === 'all'}
                  className="premium-input w-full disabled:opacity-50 !h-8 !py-1 !px-2.5 !text-[11px] font-bold"
                >
                  <option value="all">
                    {selectedCourse === 'all' ? 'Select Course First' : `All Batches (${displayedFilterBatches.length})`}
                  </option>
                  {displayedFilterBatches.map((b) => {
                    const val = b.batch_cd || b.code || String(b.year);
                    const batchLabel = b.code && b.code !== String(b.year) && !b.code.startsWith('B20')
                      ? `${b.code} (${b.year})`
                      : `${b.year} Batch`;
                    return (
                      <option key={`${b.id}_${val}`} value={val}>[#{val}] {batchLabel}</option>
                    );
                  })}
                </select>
              </div>

              {/* 6. Session */}
              <div>
                <label className="block text-[10px] font-bold text-[var(--color-ink-500)] uppercase tracking-wider mb-1.5">Session</label>
                <select
                  id="ddl_session"
                  value={selectedSession}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedSession(val);
                    fetchStudents({ sessionId: val });
                  }}
                  disabled={selectedCollege === 'all'}
                  className="premium-input w-full disabled:opacity-50 !h-8 !py-1 !px-2.5 !text-[11px]"
                >
                  <option value="all">All Sessions</option>
                  {filterSessions.map((s) => {
                    const val = s.session_cd || s.code || s.name;
                    return (
                      <option key={s.id || val} value={val}>[#{val}] {s.name || s.session_name}</option>
                    );
                  })}
                </select>
              </div>

              {/* 7. Residency */}
              <div>
                <label className="block text-[10px] font-bold text-[var(--color-ink-500)] uppercase tracking-wider mb-1.5">Residency</label>
                <select
                  value={selectedResidency}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedResidency(val);
                    fetchStudents({ residencyType: val });
                  }}
                  className="premium-input w-full !h-8 !py-1 !px-2.5 !text-[11px]"
                >
                  <option value="all">All Types</option>
                  <option value="Hosteller">Hosteller</option>
                  <option value="Day Scholar">Day Scholar</option>
                  <option value="Resident">Resident</option>
                </select>
              </div>

              {/* 8. Group */}
              <div>
                <label className="block text-[10px] font-bold text-[var(--color-ink-500)] uppercase tracking-wider mb-1.5">Group</label>
                <select
                  value={selectedGroup}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedGroup(val);
                    fetchStudents({ groupId: val });
                  }}
                  className="premium-input w-full !h-8 !py-1 !px-2.5 !text-[11px]"
                >
                  <option value="all">All Groups</option>
                  {allGroups.map((g) => (
                    <option key={g.id} value={g.id}>Group {g.code} ({g.name})</option>
                  ))}
                </select>
              </div>

              {/* 9. Prof Phase */}
              <div>
                <label className="block text-[10px] font-bold text-[var(--color-ink-500)] uppercase tracking-wider mb-1.5">Prof Phase</label>
                <select
                  value={selectedProfessionalFilter}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedProfessionalFilter(val);
                    fetchStudents({ professionalPhase: val });
                  }}
                  className="premium-input w-full !h-8 !py-1 !px-2.5 !text-[11px]"
                >
                  <option value="all">All Phases</option>
                  {allProfessionals.map((p) => (
                    <option key={p.id} value={p.name}>{p.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Linked Only toggle + view mode + action buttons (Single Compact Line) */}
            <div className="flex items-center justify-between gap-2 flex-nowrap overflow-x-auto pt-3 mt-3 border-t border-slate-200 dark:border-slate-800">
              {/* Left: Linked Only toggle & View Mode Switcher */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const next = !linkedOnly;
                    setLinkedOnly(next);
                    fetchStudents({ linkedOnly: next });
                  }}
                  className={`h-7.5 flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-bold text-[10.5px] transition-all cursor-pointer shrink-0 ${linkedOnly
                    ? 'bg-[#F36C21] text-white border-[#F36C21] shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-[#F36C21] hover:text-[#F36C21]'
                    }`}
                >
                  <span className={`w-3 h-3 rounded border flex items-center justify-center transition-all ${linkedOnly ? 'bg-white border-white' : 'border-slate-400 dark:border-slate-500'
                    }`}>
                    {linkedOnly && (
                      <svg className="w-2 h-2 text-[#F36C21]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3.5" d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </span>
                  <span>Linked Phase Only</span>
                </button>

                <select
                  value={selectedStatus}
                  onChange={(e) => {
                    const nextStatus = e.target.value as 'active' | 'inactive' | 'all';
                    setSelectedStatus(nextStatus);
                    setCurrentPage(1);
                    fetchStudents({ status: nextStatus });
                  }}
                  title="Filter Student Status"
                  className="h-7.5 px-2.5 py-0.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-[10.5px] cursor-pointer shrink-0"
                >
                  <option value="active">Status: Active Only</option>
                  <option value="inactive">Status: Inactive / Cancelled</option>
                  <option value="all">Status: All</option>
                </select>

                <div className="h-7.5 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg flex items-center border border-slate-200 dark:border-slate-700 gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setViewMode('roster')}
                    className={`h-6.5 px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer shrink-0 ${viewMode === 'roster'
                      ? 'bg-[#F36C21] text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                  >
                    📋 Roster View
                  </button>
                  <button
                    type="button"
                    onClick={() => { setViewMode('linker'); setLinkerMode('phase'); }}
                    className={`h-6.5 px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer shrink-0 ${viewMode === 'linker' && linkerMode === 'phase'
                      ? 'bg-[#F36C21] text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                  >
                    🎓 Phase Linker
                  </button>
                  <button
                    type="button"
                    onClick={() => { setViewMode('linker'); setLinkerMode('group'); }}
                    className={`h-6.5 px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer shrink-0 ${viewMode === 'linker' && linkerMode === 'group'
                      ? 'bg-[#F36C21] text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                  >
                    👥 Group Linker
                  </button>
                </div>
              </div>

              {/* Right: Reset / Apply / Sync / Excel / Register */}
              <div className="flex items-center gap-1.5 shrink-0">
                {metadataLoading && (
                  <span className="flex items-center gap-1 text-[9.5px] text-[#F36C21] font-semibold mr-1">
                    <span className="w-2.5 h-2.5 border-2 border-[#F36C21] border-t-transparent rounded-full animate-spin inline-block" />
                    Loading...
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStudentIds([]);
                    setSearchQuery('');
                    setSelectedCollege('all');
                    setSelectedCourse('all');
                    setSelectedBranch('all');
                    setSelectedBatch('all');
                    setSelectedSession('all');
                    setSelectedResidency('all');
                    setSelectedGroup('all');
                    setSelectedProfessionalFilter('all');
                    setSelectedStatus('active');
                    setLinkedOnly(false);
                    setFilterCourses([]);
                    setFilterBatches([]);
                    setFilterBranches([]);
                    setFilterSessions([]);
                    fetchStudents({
                      collegeId: 'all',
                      courseId: 'all',
                      batchId: 'all',
                      branchId: 'all',
                      sessionId: 'all',
                      residencyType: 'all',
                      groupId: 'all',
                      professionalPhase: 'all',
                      linkedOnly: false,
                      status: 'active',
                      search: '',
                    });
                  }}
                  className="h-7.5 py-1 px-2.5 rounded-lg font-bold text-[10.5px] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#F36C21] hover:text-[#F36C21] bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 transition-all cursor-pointer shadow-xs shrink-0"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={() => fetchStudents()}
                  className="h-7.5 py-1 px-2.5 rounded-lg font-bold text-[10.5px] bg-[#F36C21] hover:bg-[#E05B10] text-white border border-[#F36C21] shadow-xs transition-all cursor-pointer shrink-0"
                >
                  Apply
                </button>
                {getActiveTenantSlug().toLowerCase().includes('srms') && (
                  <button
                    type="button"
                    onClick={handleOpenSyncModal}
                    className="h-7.5 py-1 px-2.5 rounded-lg font-extrabold text-[10.5px] bg-gradient-to-r from-[#F36C21] to-[#FF8C42] hover:from-[#E05C12] hover:to-[#F36C21] text-white border border-[#F36C21] shadow-xs flex items-center gap-1 shrink-0 transition-all hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
                    title="Live sync student enrollment from SRMS ERP Portal"
                  >
                    <span className="text-xs">⚡</span>
                    <span>Sync SRMS</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsExcelImportModalOpen(true);
                    setImportParsedRows([]);
                    setImportFileName('');
                    setImportResult(null);
                    const targetCol = selectedCollege !== 'all' ? selectedCollege.replace(/['"]/g, '') : (colleges[0]?.code || colleges[0]?.colg_cd || colleges[0]?.slug || '1');
                    const targetCrs = selectedCourse !== 'all' ? selectedCourse.replace(/['"]/g, '') : (allCourses[0]?.course_cd || allCourses[0]?.code || '1');
                    const targetBr = selectedBranch !== 'all' ? selectedBranch.replace(/['"]/g, '') : (allBranches[0]?.branch_cd || allBranches[0]?.code || '1');
                    const targetBat = selectedBatch !== 'all' ? selectedBatch.replace(/['"]/g, '') : (allBatches[0]?.batch_cd || allBatches[0]?.code || '2025');
                    setImportTargetCollege(targetCol);
                    setImportTargetCourse(targetCrs);
                    setImportTargetBranch(targetBr);
                    setImportTargetBatch(targetBat);
                  }}
                  className="h-7.5 py-1 px-2.5 rounded-lg font-extrabold text-[10.5px] bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white border border-emerald-500 shadow-xs flex items-center gap-1 shrink-0 transition-all hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
                  title="Import Bulk Students from Excel / CSV spreadsheet"
                >
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m6.75 12l-3-3m0 0l-3 3m3-3v6m-1.5-15H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                  </svg>
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setEditModeId(null);
                    const defaultCol = selectedCollege !== 'all' ? selectedCollege : (colleges[0]?.code || colleges[0]?.slug || '1');
                    const defaultCollegeObj = colleges.find(c => c.code === defaultCol || c.slug === defaultCol || c.id === defaultCol) || colleges[0];
                    const defaultColName = defaultCollegeObj?.name || 'TEAM UNIVERSITY';
                    const defaultCrs = selectedCourse !== 'all' ? selectedCourse : (allCourses[0]?.course_cd || allCourses[0]?.code || '1');
                    const defaultCrsObj = allCourses.find(c => c.course_cd === defaultCrs || c.code === defaultCrs || c.id === defaultCrs);
                    const defaultCrsCode = defaultCrsObj?.course_cd || defaultCrsObj?.code || defaultCrs;
                    const defaultBat = selectedBatch !== 'all' ? selectedBatch : (allBatches[0]?.batch_cd || allBatches[0]?.code || '2026');
                    const defaultSess = selectedSession !== 'all' ? selectedSession : (allSessions[0]?.session_cd || allSessions[0]?.code || '1');
                    const sessObj = allSessions.find(s => s.session_cd === defaultSess || s.code === defaultSess || s.id === defaultSess);
                    const defaultSessName = sessObj?.name || allSessions[0]?.name || '2026-2027';

                    setFormData((prev) => ({
                      ...prev,
                      collegeId: defaultCol,
                      collegeName: defaultColName,
                      courseId: defaultCrsCode,
                      courseCode: defaultCrsCode,
                      batchId: defaultBat,
                      sessionId: defaultSess,
                      academicSession: defaultSessName,
                      firstName: '',
                      middleName: '',
                      lastName: '',
                      registrationNo: '',
                      rollNo: '',
                      mobileNumber: '',
                      emailAddress: '',
                      photoUrl: '',
                      declarationSigned: false,
                    }));
                    setCurrentStep(1);
                    setIsModalOpen(true);
                    setTimeout(() => {
                      generateRegistrationNumber(defaultSessName, defaultCol);
                    }, 50);
                  }}
                  className="h-7.5 py-1 px-2.5 rounded-lg font-bold text-[10.5px] bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-600 shadow-xs flex items-center gap-1 shrink-0 transition-all cursor-pointer"
                >
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4" />
                  </svg>
                  <span>Register Student</span>
                </button>
              </div>
            </div>
          </div>

          {/* Batch Phase / Group Linker Action Bar */}
          {viewMode === 'linker' && (
            <div className="bg-gradient-to-r from-slate-900/90 via-indigo-950/90 to-slate-900/90 border-2 border-indigo-500/40 p-6 rounded-2xl mb-8 shadow-2xl backdrop-blur-md">
              {/* Inner Mode Switcher Tabs */}
              <div className="flex items-center gap-3 mb-4 pb-3 border-b border-slate-700/50">
                <button
                  onClick={() => setLinkerMode('phase')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${linkerMode === 'phase'
                    ? 'bg-indigo-600 text-white shadow-md'
                    : 'bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700'
                    }`}
                >
                  <span>🎓</span> Professional Phase Promotion
                </button>
                <button
                  onClick={() => setLinkerMode('group')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${linkerMode === 'group'
                    ? 'bg-purple-600 text-white shadow-md'
                    : 'bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700'
                    }`}
                >
                  <span>👥</span> Academic Group Allocation
                </button>
              </div>

              {linkerMode === 'phase' ? (
                <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6">
                  <div>
                    <h3 className="text-base font-black text-white tracking-tight flex items-center gap-2">
                      <span className="p-2 bg-indigo-500/20 rounded-xl border border-indigo-500/30 text-indigo-400">⚡</span>
                      Batch-wise Professional Phase Linker & Promotion Engine
                    </h3>
                    <p className="text-xs text-slate-300 mt-2 max-w-2xl leading-relaxed">
                      Filter by a specific batch above, click <b>Select All</b>, choose the required Professional Phase (e.g., <i>Prof 1, Prof 2, Prof 3 Part 1</i>), and save. When advancing academic years, re-filter the batch already linked with Prof 1 and promote them to Prof 2 in PostgreSQL.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto">
                    <button
                      onClick={() => {
                        if (selectedStudentIds.length === filteredStudents.length && filteredStudents.length > 0) {
                          setSelectedStudentIds([]);
                        } else {
                          setSelectedStudentIds(filteredStudents.map(s => s.id));
                        }
                      }}
                      className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 font-bold text-xs text-white transition-all whitespace-nowrap flex items-center justify-center gap-2 shadow-sm"
                    >
                      <input
                        type="checkbox"
                        checked={filteredStudents.length > 0 && selectedStudentIds.length === filteredStudents.length}
                        readOnly
                        className="rounded border-slate-600 bg-slate-900 text-indigo-600 pointer-events-none w-3.5 h-3.5"
                      />
                      <span>{selectedStudentIds.length === filteredStudents.length && filteredStudents.length > 0 ? 'Deselect All' : 'Select All Batch'} ({selectedStudentIds.length})</span>
                    </button>

                    <select
                      value={targetProfessionalId}
                      onChange={(e) => setTargetProfessionalId(e.target.value)}
                      className="bg-slate-900 border-2 border-indigo-500/80 hover:border-indigo-400 rounded-xl px-4 py-2.5 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all flex-1 sm:w-64"
                    >
                      <option value="" disabled>Select Target Professional Phase...</option>
                      {allProfessionals.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={handleBulkLink}
                      disabled={isLinking || selectedStudentIds.length === 0 || !targetProfessionalId}
                      className="px-5 py-2.5 rounded-xl bg-[#F36C21] hover:bg-[#E05B10] disabled:opacity-50 disabled:pointer-events-none font-black text-xs text-white shadow-lg shadow-orange-600/30 hover:shadow-orange-500/50 transition-all flex items-center justify-center gap-2 whitespace-nowrap border border-orange-500 cursor-pointer"
                    >
                      {isLinking ? (
                        <>
                          <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                          <span>Promoting Batch...</span>
                        </>
                      ) : (
                        <>
                          <span>💾</span> Save & Activate Phase
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6">
                  <div>
                    <h3 className="text-base font-black text-white tracking-tight flex items-center gap-2">
                      <span className="p-2 bg-purple-500/20 rounded-xl border border-purple-500/30 text-purple-400">👥</span>
                      Batch-wise Academic Group Linker & Allocation Engine
                    </h3>
                    <p className="text-xs text-slate-300 mt-2 max-w-2xl leading-relaxed">
                      Filter students by batch or course, select students using checkboxes (e.g. <b>Group A</b> first 50 students, <b>Group B</b> next 50 students), choose the Academic Group from Group Master, and click <b>Save & Assign Group</b>.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto">
                    <button
                      onClick={() => {
                        if (selectedStudentIds.length === filteredStudents.length && filteredStudents.length > 0) {
                          setSelectedStudentIds([]);
                        } else {
                          setSelectedStudentIds(filteredStudents.map(s => s.id));
                        }
                      }}
                      className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 font-bold text-xs text-white transition-all whitespace-nowrap flex items-center justify-center gap-2 shadow-sm"
                    >
                      <input
                        type="checkbox"
                        checked={filteredStudents.length > 0 && selectedStudentIds.length === filteredStudents.length}
                        readOnly
                        className="rounded border-slate-600 bg-slate-900 text-purple-600 pointer-events-none w-3.5 h-3.5"
                      />
                      <span>{selectedStudentIds.length === filteredStudents.length && filteredStudents.length > 0 ? 'Deselect All' : 'Select Batch Students'} ({selectedStudentIds.length})</span>
                    </button>

                    <select
                      value={targetGroupId}
                      onChange={(e) => setTargetGroupId(e.target.value)}
                      className="bg-slate-900 border-2 border-purple-500/80 hover:border-purple-400 rounded-xl px-4 py-2.5 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-purple-500 transition-all flex-1 sm:w-64"
                    >
                      <option value="" disabled>Select Target Academic Group...</option>
                      {allGroups.map((g) => (
                        <option key={g.id} value={g.id}>Group {g.code} ({g.name})</option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={handleBulkLinkGroup}
                      disabled={isGroupLinking || selectedStudentIds.length === 0 || !targetGroupId}
                      className="px-5 py-2.5 rounded-xl bg-[#F36C21] hover:bg-[#E05B10] disabled:opacity-50 disabled:pointer-events-none font-black text-xs text-white shadow-lg shadow-orange-600/30 hover:shadow-orange-500/50 transition-all flex items-center justify-center gap-2 whitespace-nowrap border border-orange-500 cursor-pointer"
                    >
                      {isGroupLinking ? (
                        <>
                          <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                          <span>Assigning Group...</span>
                        </>
                      ) : (
                        <>
                          <span>💾</span> Save & Assign Group
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Admin Roster Selection & Bulk Delete Bar */}
          {isAdminRole && viewMode === 'roster' && filteredStudents.length > 0 && (
            <div className="mb-4 rounded-[22px] border border-[#E7EAF3] dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-3.5 shadow-soft flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#5B4BFF]/10 text-[#5B4BFF] dark:text-[#7867FF] text-[10px] font-black uppercase tracking-wider">
                  🛡️ Admin Maintenance
                </span>
                <span className="text-xs font-bold text-[#1B1E28] dark:text-white">
                  {filteredStudents.length} student{filteredStudents.length === 1 ? '' : 's'} matching current database filter
                </span>
                {selectedStudentIds.length > 0 && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#F36C21]/10 text-[#F36C21] text-[11px] font-extrabold">
                    {selectedStudentIds.length} selected
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const allPageIds = paginatedStudents.map((s) => s.id);
                    const allPageSelected = allPageIds.length > 0 && allPageIds.every((id) => selectedStudentIds.includes(id));
                    if (allPageSelected) {
                      setSelectedStudentIds((prev) => prev.filter((id) => !allPageIds.includes(id)));
                    } else {
                      setSelectedStudentIds((prev) => Array.from(new Set([...prev, ...allPageIds])));
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 hover:border-[#5B4BFF] text-[#4E5969] dark:text-slate-200 text-[11px] font-bold transition-all cursor-pointer"
                >
                  {paginatedStudents.length > 0 && paginatedStudents.every((s) => selectedStudentIds.includes(s.id))
                    ? `Deselect Page (${paginatedStudents.length})`
                    : `Select Page (${paginatedStudents.length})`}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (selectedStudentIds.length === filteredStudents.length && filteredStudents.length > 0) {
                      setSelectedStudentIds([]);
                    } else {
                      setSelectedStudentIds(filteredStudents.map((s) => s.id));
                    }
                  }}
                  className={`px-3.5 py-1.5 rounded-xl border text-[11px] font-extrabold transition-all cursor-pointer ${
                    selectedStudentIds.length === filteredStudents.length && filteredStudents.length > 0
                      ? 'bg-[#5B4BFF] text-white border-[#5B4BFF] shadow-xs'
                      : 'bg-white dark:bg-slate-800 text-[#5B4BFF] dark:text-[#7867FF] border-[#5B4BFF]/40 hover:bg-[#5B4BFF]/5'
                  }`}
                >
                  {selectedStudentIds.length === filteredStudents.length && filteredStudents.length > 0
                    ? `☑ Deselect All (${filteredStudents.length})`
                    : `☐ Select All from Database (${filteredStudents.length})`}
                </button>

                {selectedStudentIds.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setSelectedStudentIds([])}
                      className="px-2.5 py-1.5 rounded-xl border border-[#E7EAF3] dark:border-slate-700 text-[#4E5969] dark:text-slate-300 hover:text-[#1B1E28] dark:hover:text-white text-[11px] font-bold transition-all cursor-pointer"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsDeleteConfirmOpen(true)}
                      disabled={isBulkDeleting}
                      className="px-4 py-1.5 rounded-xl bg-[#F04438] hover:bg-red-700 text-white text-[11px] font-black shadow-md shadow-red-500/20 flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                    >
                      <span>🗑️</span>
                      <span>Delete Selected ({selectedStudentIds.length})</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Directory DataTable */}
          <div id="student-cohort-table-section" className="premium-table-wrapper">
            <div className="overflow-x-auto">
              <table className="premium-table">
                <thead>
                  <tr>
                    {(viewMode === 'linker' || isAdminRole) && (
                      <th className="pl-5 w-12 text-center">
                        <input
                          type="checkbox"
                          title={
                            filteredStudents.length > 0 && selectedStudentIds.length === filteredStudents.length
                              ? 'Deselect all students'
                              : `Select all ${filteredStudents.length} filtered students from database`
                          }
                          checked={filteredStudents.length > 0 && selectedStudentIds.length === filteredStudents.length}
                          onChange={(e) => {
                            if (e.target.checked) setSelectedStudentIds(filteredStudents.map(s => s.id));
                            else setSelectedStudentIds([]);
                          }}
                          className="rounded border-[var(--color-border)] bg-[var(--color-bg-sunken)] text-[var(--color-primary-700)] focus:ring-[var(--color-primary-700)] w-4 h-4 cursor-pointer"
                        />
                      </th>
                    )}
                    <th className="w-10 text-center pl-3">S.No</th>
                    <th className="w-12 text-center">Photo</th>
                    <th>Reg No</th>
                    <th>Roll No</th>
                    <th>Name</th>
                    <th>College</th>
                    <th>Course / Batch</th>
                    <th>Session</th>
                    <th>Residency</th>
                    <th>Quota</th>
                    <th>Status</th>
                    <th className="pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)] text-xs font-medium">
                  {loading ? (
                    <TableSkeleton isLinker={viewMode === 'linker' || isAdminRole} rowCount={8} />
                  ) : filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={(viewMode === 'linker' || isAdminRole) ? 13 : 12} className="p-12 text-center text-slate-500 font-medium">
                        <div className="max-w-md mx-auto space-y-3">
                          <span className="text-3xl">👥</span>
                          <h4 className="text-sm font-black text-slate-900 dark:text-white">No Registered Students Found</h4>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            No students match the current filter selection ({selectedCollege !== 'all' ? (colleges.find(c => c.id === selectedCollege || c.slug === selectedCollege)?.name || selectedCollege) : 'All Colleges'}
                            {selectedCourse !== 'all' ? ` • ${filterCourses.find(c => c.id === selectedCourse)?.name || selectedCourse}` : ''}
                            {selectedBranch !== 'all' ? ` • ${filterBranches.find(b => b.id === selectedBranch)?.name || selectedBranch}` : ''}
                            {selectedBatch !== 'all' ? ` • Batch ${filterBatches.find(b => b.id === selectedBatch)?.code || selectedBatch}` : ''}).
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setEditModeId(null);
                              setFormData((prev) => ({
                                ...prev,
                                firstName: '',
                                middleName: '',
                                lastName: '',
                                registrationNo: '',
                                rollNo: '',
                                mobileNumber: '',
                                emailAddress: '',
                                declarationSigned: false,
                              }));
                              setCurrentStep(1);
                              setIsModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F36C21] hover:bg-[#E05B10] text-white text-xs font-bold shadow-md transition-all cursor-pointer"
                          >
                            + Register Student Under This Selection
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    paginatedStudents.map((student, sIdx) => (
                      <tr key={student.id} className="transition-colors">
                        {(viewMode === 'linker' || isAdminRole) && (
                          <td className="pl-5 text-center">
                            <input
                              type="checkbox"
                              checked={selectedStudentIds.includes(student.id)}
                              onChange={(e) => {
                                if (e.target.checked) setSelectedStudentIds(prev => [...prev, student.id]);
                                else setSelectedStudentIds(prev => prev.filter(id => id !== student.id));
                              }}
                              className="rounded border-[var(--color-border)] bg-[var(--color-bg-sunken)] text-[var(--color-primary-700)] focus:ring-[var(--color-primary-700)] w-4 h-4 cursor-pointer"
                            />
                          </td>
                        )}
                        <td className="text-center font-bold text-[var(--color-ink-500)] text-[11px] pl-3">
                          {(currentPage - 1) * ITEMS_PER_PAGE + sIdx + 1}
                        </td>
                        <td className="w-12 text-center py-2.5">
                          <div className="relative w-8 h-8 rounded-full overflow-hidden border border-[var(--color-border)] bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto shadow-xs">
                            {student.photo_url ? (
                              <img
                                src={student.photo_url}
                                alt={student.name}
                                loading="lazy"
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  (e.target as HTMLElement).style.display = 'none';
                                  const fb = (e.target as HTMLElement).parentElement?.querySelector('.avatar-fallback') as HTMLElement;
                                  if (fb) fb.style.display = 'flex';
                                }}
                              />
                            ) : null}
                            <div
                              className={`w-full h-full bg-gradient-to-tr from-indigo-600 to-violet-500 text-white flex items-center justify-center text-[10px] font-black avatar-fallback ${student.photo_url ? 'hidden' : 'flex'}`}
                            >
                              {student.name?.charAt(0)?.toUpperCase() || '?'}
                            </div>
                          </div>
                        </td>
                        <td className="font-extrabold text-[var(--color-primary-700)] font-mono tracking-tight">{student.registration_no || '—'}</td>
                        <td className="font-mono text-[var(--color-ink-700)]">{student.rollno || '—'}</td>
                        <td>
                          <div className="font-bold text-[var(--color-ink-900)] uppercase">{student.name}</div>
                          {student.father_name && (
                            <div className="text-[10px] text-[var(--color-ink-500)] font-medium">F: {student.father_name}</div>
                          )}
                        </td>
                        <td className="text-[var(--color-ink-700)] text-[11px]">{student.college_name || '—'}</td>
                        <td>
                          <div className="font-bold text-[var(--color-ink-900)]">{student.course_code || 'BCA'}</div>
                          <div className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold font-mono">
                            {formatBatchLabel(student.batch_code || student.batch_name || student.admission_year)}
                          </div>
                          <div className="flex flex-wrap items-center gap-1 mt-1">
                            {student.professional_phase && (
                              <span className="premium-badge bg-[var(--color-primary-100)] text-[var(--color-primary-700)] inline-block text-[9px]">
                                {student.professional_phase.match(/^(1st|2nd|3rd|4th|5th)/i) ? `${student.professional_phase.match(/^(1st|2nd|3rd|4th|5th)/i)?.[0]} Prof` : student.professional_phase}
                              </span>
                            )}
                            {student.group_code && (
                              <span className="premium-badge bg-purple-500/20 text-purple-700 dark:text-purple-300 inline-block border border-purple-400/30 font-bold text-[9px]">
                                👥 Group {student.group_code}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="font-mono text-[var(--color-ink-700)]">{student.academic_session ? student.academic_session.split(' ')[0] : '—'}</td>
                        <td>
                          <span className={`premium-badge ${student.residency_type === 'Hosteller'
                            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                            : student.residency_type === 'Resident'
                              ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20'
                              : 'bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20'
                            }`}>
                            {student.residency_type || 'Day Scholar'}
                          </span>
                        </td>
                        <td className="text-[var(--color-ink-500)] font-mono text-[10px]">{student.admission_type || '—'}</td>
                        <td>
                          <span className={`premium-badge ${student.is_active
                            ? 'bg-[var(--color-success-tint)] text-[var(--color-success)] border border-[var(--color-success)]/10'
                            : 'bg-[var(--color-danger-tint)] text-[var(--color-danger)] border border-[var(--color-danger)]/10'
                            }`}>
                            {student.admission_status || (student.is_active ? 'ACTIVE' : 'INACTIVE')}
                          </span>
                        </td>
                        <td className="pr-5 text-right whitespace-nowrap">
                          <ActionButtons
                            onView={() => handleViewStudent(student.id)}
                            onEdit={() => handleEdit(student.id)}
                            onDelete={isAdminRole ? () => handleDelete(student.id) : undefined}
                          />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls Footer */}
            {totalItems > 0 && (() => {
              const pages: Array<number | 'ellipsis-left' | 'ellipsis-right'> = [];
              if (totalPages <= 7) {
                for (let i = 1; i <= totalPages; i++) pages.push(i);
              } else {
                pages.push(1);
                if (currentPage > 3) pages.push('ellipsis-left');
                const start = Math.max(2, currentPage - 1);
                const end = Math.min(totalPages - 1, currentPage + 1);
                for (let i = start; i <= end; i++) pages.push(i);
                if (currentPage < totalPages - 2) pages.push('ellipsis-right');
                pages.push(totalPages);
              }

              return (
                <div className="px-4 py-3.5 border-t border-[var(--color-border)] bg-[var(--color-bg-sunken)] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-semibold text-[var(--color-ink-700)]">
                  <div className="whitespace-nowrap">
                    Showing <span className="font-black text-[#1B1E28] dark:text-white">{startIndex + 1}–{Math.min(startIndex + ITEMS_PER_PAGE, totalItems)}</span> of <span className="font-black text-[#1B1E28] dark:text-white">{totalItems}</span> records
                    <span className="ml-2 text-[11px] text-slate-400">(Page {currentPage} of {totalPages})</span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap justify-center">
                    <button
                      type="button"
                      disabled={currentPage === 1}
                      onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                      className="px-3 py-1.5 rounded-lg bg-[var(--color-bg-surface)] hover:bg-[#5B4BFF] hover:text-white text-[var(--color-primary-700)] border border-[var(--color-border)] disabled:opacity-40 disabled:hover:bg-[var(--color-bg-surface)] disabled:hover:text-[var(--color-primary-700)] transition-all font-bold whitespace-nowrap cursor-pointer"
                    >
                      ← Previous
                    </button>
                    <div className="flex items-center gap-1">
                      {pages.map((item) =>
                        typeof item === 'string' ? (
                          <span key={item} className="w-7 h-7 flex items-center justify-center text-slate-400 font-bold select-none">
                            …
                          </span>
                        ) : (
                          <button
                            key={item}
                            type="button"
                            onClick={() => setCurrentPage(item)}
                            className={`min-w-[28px] h-7 px-2 rounded-lg flex items-center justify-center text-xs transition-all cursor-pointer ${currentPage === item
                              ? 'bg-[#5B4BFF] text-white font-black shadow-sm shadow-[#5B4BFF]/30'
                              : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-indigo-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold'
                              }`}
                          >
                            {item}
                          </button>
                        ),
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={currentPage === totalPages}
                      onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                      className="px-3 py-1.5 rounded-lg bg-[var(--color-bg-surface)] hover:bg-[#5B4BFF] hover:text-white text-[var(--color-primary-700)] border border-[var(--color-border)] disabled:opacity-40 disabled:hover:bg-[var(--color-bg-surface)] disabled:hover:text-[var(--color-primary-700)] transition-all font-bold whitespace-nowrap cursor-pointer"
                    >
                      Next →
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </main>

      {/* 6-Step Progressive Wizard Form Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-50 dark:bg-slate-950/80 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-3xl w-full max-w-4xl p-6 md:p-8 max-h-[90vh] overflow-y-auto flex flex-col justify-between shadow-2xl glass-card">
            {/* Stepper Progress Bar */}
            <div>
              <div className="flex justify-between items-center mb-6 border-b border-slate-300 dark:border-slate-800 pb-4">
                <div>
                  <h3 className="text-lg font-black text-slate-900 dark:text-white">
                    {editModeId ? 'Edit Student Profile' : (isFormMedicalCourse ? 'Medical Student Registration' : (activeModalCollege?.name ? `${activeModalCollege.name} Student Registration` : 'Student Registration'))}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    Step {currentStep} of 6 — {
                      currentStep === 1 ? 'Academic & College Enrollment' :
                        currentStep === 2 ? 'Personal Details' :
                          currentStep === 3 ? 'Guardian & Addresses' :
                            currentStep === 4 ? (isFormMedicalCourse ? 'NEET & Educational Qualifications' : 'Educational Qualifications & Academic History') :
                              currentStep === 5 ? 'Hostel, Transport & Bank Details' :
                                (isFormMedicalCourse ? 'Medical Fitness & Digital Declaration' : 'Enrollment Verification & Digital Declaration')
                    }
                  </p>
                </div>
                <button
                  onClick={() => setIsModalOpen(false)}
                  className="w-8 h-8 rounded-full bg-slate-200/80 dark:bg-slate-200 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors"
                  aria-label="Close modal"
                >
                  <X size={18} strokeWidth={2} />
                </button>
              </div>

              {/* Stepper Wizard Indicator */}
              <div className="flex items-center justify-between w-full max-w-2xl mx-auto mb-8 px-4">
                {[1, 2, 3, 4, 5, 6].map((step, idx) => (
                  <div key={step} className="flex-1 flex items-center">
                    <div className="flex flex-col items-center">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all ${currentStep === step
                        ? 'bg-indigo-600 text-slate-900 dark:text-white ring-4 ring-indigo-500/30'
                        : currentStep > step
                          ? 'bg-emerald-500 text-slate-900 dark:text-white font-black'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                        }`}>
                        {currentStep > step ? 'âœ“' : step}
                      </div>
                    </div>
                    {idx < 5 && (
                      <div className={`flex-1 h-0.5 mx-2 transition-all ${currentStep > step ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-slate-800'
                        }`} />
                    )}
                  </div>
                ))}
              </div>

              {/* Step Forms */}
              <div className="space-y-6 min-h-[40vh]">
                {/* STEP 1: Academic & College Enrollment */}
                {currentStep === 1 && (
                  metadataLoading ? (
                    <FormSkeleton />
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">College Name *</label>
                        <select
                          value={formData.collegeId}
                          onChange={(e) => handleCollegeChange(e.target.value)}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                        >
                          <option value="">Select College</option>
                          {colleges.map((c) => (
                            <option key={c.id} value={c.code}>[#{c.code || '1'}] {c.name}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Course *</label>
                        <select
                          value={formData.courseId}
                          onChange={(e) => handleCourseChange(e.target.value)}
                          disabled={!formData.collegeId || metadataLoading}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors disabled:opacity-50"
                        >
                          <option value="">{metadataLoading ? 'Loading courses...' : 'Select Course'}</option>
                          {filteredCourses.map((c) => (
                            <option key={c.id} value={c.course_cd || c.code}>[#{c.course_cd || c.code}] {c.name}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Academic Session *</label>
                        <select
                          value={formData.sessionId}
                          onChange={(e) => handleSessionChange(e.target.value)}
                          disabled={!formData.collegeId || metadataLoading}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors disabled:opacity-50"
                        >
                          <option value="">{metadataLoading ? 'Loading sessions...' : 'Select Academic Session'}</option>
                          {filteredSessions.map((s) => {
                            const val = s.session_cd || s.code || s.name;
                            return (
                              <option key={s.id || val} value={val}>[#{val}] {s.name || s.session_name}</option>
                            );
                          })}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Batch *</label>
                        <select
                          value={formData.batchId}
                          onChange={(e) => handleBatchChange(e.target.value)}
                          disabled={!formData.courseId || metadataLoading}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors disabled:opacity-50"
                        >
                          <option value="">{metadataLoading ? 'Loading batches...' : (!formData.courseId ? 'Select Course First' : 'Select Batch')}</option>
                          {filteredBatches.map((b) => {
                            const val = b.batch_cd || b.code || String(b.year);
                            return (
                              <option key={b.id || val} value={val}>[#{val}] {b.code} ({b.year})</option>
                            );
                          })}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Branch / Department</label>
                        <select
                          value={formData.branchId}
                          onChange={(e) => setFormData({ ...formData, branchId: e.target.value })}
                          disabled={!formData.courseId || metadataLoading}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors disabled:opacity-50"
                        >
                          <option value="">{metadataLoading ? 'Loading branches...' : (!formData.courseId ? 'Select Course First' : 'Select Branch (Optional)')}</option>
                          {formFilteredBranches.map((b) => {
                            const val = b.branch_cd || b.code;
                            return (
                              <option key={`${b.id}_${val}`} value={val}>[#{val}] {b.name}</option>
                            );
                          })}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">
                          {isFormMedicalCourse ? 'Professional Phase' : 'Academic Semester / Year'}
                        </label>
                        <select
                          value={formData.professionalPhase}
                          onChange={(e) => setFormData({ ...formData, professionalPhase: e.target.value })}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                        >
                          {allProfessionals && allProfessionals.length > 0 ? (
                            allProfessionals.map((p) => (
                              <option key={p.id} value={p.name}>{p.name}</option>
                            ))
                          ) : isFormMedicalCourse ? (
                            <>
                              <option value="1st Professional MBBS (Phase I)">1st Professional MBBS (Phase I)</option>
                              <option value="2nd Professional MBBS (Phase II)">2nd Professional MBBS (Phase II)</option>
                              <option value="3rd Professional MBBS Part I (Phase III-1)">3rd Professional MBBS Part I (Phase III-1)</option>
                              <option value="4th Professional MBBS Part II (Phase III-2)">4th Professional MBBS Part II (Phase III-2)</option>
                            </>
                          ) : (
                            <>
                              <option value="Semester 1 (1st Year)">Semester 1 (1st Year)</option>
                              <option value="Semester 2 (1st Year)">Semester 2 (1st Year)</option>
                              <option value="Semester 3 (2nd Year)">Semester 3 (2nd Year)</option>
                              <option value="Semester 4 (2nd Year)">Semester 4 (2nd Year)</option>
                              <option value="Semester 5 (3rd Year)">Semester 5 (3rd Year)</option>
                              <option value="Semester 6 (3rd Year)">Semester 6 (3rd Year)</option>
                              <option value="Semester 7 (4th Year)">Semester 7 (4th Year)</option>
                              <option value="Semester 8 (4th Year)">Semester 8 (4th Year)</option>
                            </>
                          )}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Residency Category *</label>
                        <select
                          value={formData.residencyType}
                          onChange={(e) => setFormData({ ...formData, residencyType: e.target.value })}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                        >
                          <option value="Hosteller">Hosteller</option>
                          <option value="Day Scholar">Day Scholar</option>
                          <option value="Resident">Resident</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Admission Quota</label>
                        <select
                          value={formData.admissionType}
                          onChange={(e) => setFormData({ ...formData, admissionType: e.target.value })}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                        >
                          <option value="Government Quota">Government Quota</option>
                          <option value="Management Quota">Management Quota</option>
                          <option value="NRI Quota">NRI Quota</option>
                          <option value="AIQ">All India Quota (AIQ)</option>
                          <option value="State Quota">State Quota</option>
                        </select>
                      </div>

                      <div>
                        <div className="flex justify-between items-center mb-2">
                          <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Registration Number *</label>
                          <button
                            type="button"
                            onClick={() => generateRegistrationNumber()}
                            className="text-[9.5px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                          >
                            ⚡ Auto-Generate
                          </button>
                        </div>
                        <input
                          type="text"
                          value={formData.registrationNo}
                          onChange={(e) => setFormData({ ...formData, registrationNo: e.target.value })}
                          placeholder="Auto-generated based on Session"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Roll Number (Optional for new entry)</label>
                        <input
                          type="number"
                          value={formData.rollNo}
                          onChange={(e) => setFormData({ ...formData, rollNo: e.target.value })}
                          placeholder="Assign roll number (numeric)"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                        />
                      </div>
                    </div>
                  )
                )}

                {/* STEP 2: Personal Information */}
                {currentStep === 2 && (
                  <div className="space-y-6">
                    {/* Photo Upload & Preview */}
                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6 p-4 bg-indigo-500/5 dark:bg-indigo-950/20 border border-indigo-500/20 rounded-2xl">
                      <div className="relative flex-shrink-0">
                        {formData.photoUrl ? (
                          <img
                            src={formData.photoUrl}
                            alt="Student Photo"
                            className="w-24 h-28 rounded-xl object-cover border-2 border-[#5B4BFF] shadow-lg shadow-indigo-500/20 bg-slate-800"
                            onError={(e) => {
                              (e.target as HTMLElement).style.display = 'none';
                            }}
                          />
                        ) : (
                          <div className="w-24 h-28 rounded-xl bg-gradient-to-br from-slate-700 to-slate-800 border-2 border-dashed border-slate-600 flex flex-col items-center justify-center gap-2">
                            <span className="text-3xl">📷</span>
                            <span className="text-[9px] text-slate-400 uppercase font-bold">No Photo</span>
                          </div>
                        )}
                        {formData.photoUrl && (
                          <button
                            type="button"
                            onClick={() => setFormData({ ...formData, photoUrl: '' })}
                            className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-rose-500 text-white text-[10px] flex items-center justify-center shadow hover:bg-rose-600 cursor-pointer"
                            title="Remove Photo"
                          >✕</button>
                        )}
                      </div>
                      <div className="flex-1 space-y-2.5 w-full">
                        <div>
                          <h4 className="text-xs font-black text-slate-900 dark:text-white mb-0.5 uppercase tracking-wider">Student Profile / Passport Photo</h4>
                          <p className="text-[10px] text-slate-500">Upload a recent photo (JPG/PNG/WEBP, max 5MB) or enter image URL below.</p>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-2 px-3.5 py-2 bg-[#5B4BFF] hover:bg-indigo-700 text-white text-[11px] font-bold rounded-xl cursor-pointer transition-all shadow-xs">
                            <span>📁 Choose File</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/jpg"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                if (file.size > 5 * 1024 * 1024) { alert('Photo must be under 5MB'); return; }
                                const reader = new FileReader();
                                reader.onloadend = () => {
                                  setFormData((prev) => ({ ...prev, photoUrl: reader.result as string }));
                                };
                                reader.readAsDataURL(file);
                              }}
                            />
                          </label>

                          <div className="flex-1 min-w-[200px]">
                            <input
                              type="text"
                              value={formData.photoUrl?.startsWith('data:') ? 'Local Image Selected (Base64)' : (formData.photoUrl || '')}
                              disabled={Boolean(formData.photoUrl?.startsWith('data:'))}
                              onChange={(e) => setFormData({ ...formData, photoUrl: e.target.value })}
                              placeholder="Or paste Direct Image URL (https://...)"
                              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-[#5B4BFF] rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">First Name *</label>
                        <input
                          type="text"
                          value={formData.firstName}
                          onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                          placeholder="Rahul"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Middle Name</label>
                        <input
                          type="text"
                          value={formData.middleName}
                          onChange={(e) => setFormData({ ...formData, middleName: e.target.value })}
                          placeholder="Kumar"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Last Name *</label>
                        <input
                          type="text"
                          value={formData.lastName}
                          onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                          placeholder="Sharma"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Gender</label>
                        <select
                          value={formData.gender}
                          onChange={(e) => setFormData({ ...formData, gender: e.target.value })}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                        >
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                          <option value="Other">Other</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Date of Birth</label>
                        <input
                          type="date"
                          value={formData.dob}
                          onChange={(e) => setFormData({ ...formData, dob: e.target.value })}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Blood Group</label>
                        <select
                          value={formData.bloodGroup}
                          onChange={(e) => setFormData({ ...formData, bloodGroup: e.target.value })}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                        >
                          <option value="A+">A+</option>
                          <option value="A-">A-</option>
                          <option value="B+">B+</option>
                          <option value="B-">B-</option>
                          <option value="O+">O+</option>
                          <option value="O-">O-</option>
                          <option value="AB+">AB+</option>
                          <option value="AB-">AB-</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Aadhaar Number (12 digits)</label>
                        <input
                          type="text"
                          maxLength={12}
                          value={formData.aadhaarNo}
                          onChange={(e) => setFormData({ ...formData, aadhaarNo: e.target.value })}
                          placeholder="123456789012"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">PAN Number (Optional)</label>
                        <input
                          type="text"
                          value={formData.panNo}
                          onChange={(e) => setFormData({ ...formData, panNo: e.target.value.toUpperCase() })}
                          placeholder="ABCDE1234F"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Mobile Number *</label>
                        <input
                          type="text"
                          value={formData.mobileNumber}
                          onChange={(e) => setFormData({ ...formData, mobileNumber: e.target.value })}
                          placeholder="9876543210"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Email Address</label>
                        <input
                          type="email"
                          value={formData.emailAddress}
                          onChange={(e) => setFormData({ ...formData, emailAddress: e.target.value })}
                          placeholder="rahul.sharma@mederp.edu"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 3: Parents & Address */}
                {currentStep === 3 && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Father's Name</label>
                        <input
                          type="text"
                          value={formData.fatherName}
                          onChange={(e) => setFormData({ ...formData, fatherName: e.target.value })}
                          placeholder="Rakesh Sharma"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Father's Occupation</label>
                        <input
                          type="text"
                          value={formData.fatherOccupation}
                          onChange={(e) => setFormData({ ...formData, fatherOccupation: e.target.value })}
                          placeholder="Doctor"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Father's Mobile</label>
                        <input
                          type="text"
                          value={formData.fatherMobile}
                          onChange={(e) => setFormData({ ...formData, fatherMobile: e.target.value })}
                          placeholder="9876543211"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Mother's Name</label>
                        <input
                          type="text"
                          value={formData.motherName}
                          onChange={(e) => setFormData({ ...formData, motherName: e.target.value })}
                          placeholder="Sunita Sharma"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Mother's Occupation</label>
                        <input
                          type="text"
                          value={formData.motherOccupation}
                          onChange={(e) => setFormData({ ...formData, motherOccupation: e.target.value })}
                          placeholder="Professor"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Annual Family Income (INR)</label>
                        <input
                          type="number"
                          value={formData.annualIncome}
                          onChange={(e) => setFormData({ ...formData, annualIncome: Number(e.target.value) })}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                        />
                      </div>
                    </div>

                    <div className="border-t border-slate-300/40 dark:border-slate-300 dark:border-slate-800/40 pt-4">
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white mb-4 uppercase tracking-wider">Permanent Address</h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="md:col-span-2">
                          <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Address Line 1</label>
                          <input
                            type="text"
                            value={formData.permanentAddress1}
                            onChange={(e) => setFormData({ ...formData, permanentAddress1: e.target.value })}
                            placeholder="123 Civil Lines"
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Address Line 2 (Optional)</label>
                          <input
                            type="text"
                            value={formData.permanentAddress2}
                            onChange={(e) => setFormData({ ...formData, permanentAddress2: e.target.value })}
                            placeholder="Near Central Park"
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">City</label>
                          <input
                            type="text"
                            value={formData.permanentCity}
                            onChange={(e) => setFormData({ ...formData, permanentCity: e.target.value })}
                            placeholder="Bareilly"
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">State</label>
                          <input
                            type="text"
                            value={formData.permanentState}
                            onChange={(e) => setFormData({ ...formData, permanentState: e.target.value })}
                            placeholder="Uttar Pradesh"
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Pincode</label>
                          <input
                            type="text"
                            value={formData.permanentPincode}
                            onChange={(e) => setFormData({ ...formData, permanentPincode: e.target.value })}
                            placeholder="243001"
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 4: Educational & NEET Qualification */}
                {currentStep === 4 && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div>
                        <h4 className="text-xs font-bold text-slate-900 dark:text-white mb-4 uppercase tracking-wider">Class 10 Qualifications</h4>
                        <div className="space-y-4">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Board</label>
                            <input
                              type="text"
                              value={formData.class10Board}
                              onChange={(e) => setFormData({ ...formData, class10Board: e.target.value })}
                              placeholder="CBSE / ICSE / UP Board"
                              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Percentage Obtained</label>
                            <input
                              type="number"
                              value={formData.class10Pct}
                              onChange={(e) => setFormData({ ...formData, class10Pct: Number(e.target.value) })}
                              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                            />
                          </div>
                        </div>
                      </div>

                      <div>
                        <h4 className="text-xs font-bold text-slate-900 dark:text-white mb-4 uppercase tracking-wider">Class 12 Marks Checklist</h4>
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Physics (%)</label>
                            <input
                              type="number"
                              value={formData.class12Physics}
                              onChange={(e) => setFormData({ ...formData, class12Physics: Number(e.target.value) })}
                              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Chemistry (%)</label>
                            <input
                              type="number"
                              value={formData.class12Chemistry}
                              onChange={(e) => setFormData({ ...formData, class12Chemistry: Number(e.target.value) })}
                              className="w-full bg-slate-955 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Biology (%)</label>
                            <input
                              type="number"
                              value={formData.class12Biology}
                              onChange={(e) => setFormData({ ...formData, class12Biology: Number(e.target.value) })}
                              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">English (%)</label>
                            <input
                              type="number"
                              value={formData.class12English}
                              onChange={(e) => setFormData({ ...formData, class12English: Number(e.target.value) })}
                              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none font-mono"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {isFormMedicalCourse && (
                      <div className="border-t border-slate-300/40 dark:border-slate-300 dark:border-slate-800/40 pt-4">
                        <h4 className="text-xs font-bold text-slate-900 dark:text-white mb-4 uppercase tracking-wider">NEET Score & Rank Details</h4>
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">NEET Roll Number</label>
                            <input
                              type="text"
                              value={formData.neetRollNo}
                              onChange={(e) => setFormData({ ...formData, neetRollNo: e.target.value })}
                              placeholder="24041012345"
                              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">NEET Score (out of 720)</label>
                            <input
                              type="number"
                              value={formData.neetScore}
                              onChange={(e) => setFormData({ ...formData, neetScore: Number(e.target.value) })}
                              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">NEET Percentile</label>
                            <input
                              type="number"
                              step="0.001"
                              value={formData.neetPercentile}
                              onChange={(e) => setFormData({ ...formData, neetPercentile: Number(e.target.value) })}
                              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">NEET All India Rank (AIR)</label>
                            <input
                              type="number"
                              value={formData.neetAirRank}
                              onChange={(e) => setFormData({ ...formData, neetAirRank: Number(e.target.value) })}
                              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* STEP 5: Hostel, Transport & Bank Details */}
                {currentStep === 5 && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div className="bg-slate-50 dark:bg-slate-950/40 p-5 rounded-2xl border border-slate-300 dark:border-slate-800">
                        <h4 className="text-xs font-bold text-slate-900 dark:text-white mb-4 uppercase tracking-wider">Hostel & Campus Facilities</h4>
                        <div className="space-y-4">
                          <label className="flex items-center gap-3 text-xs text-slate-700 dark:text-slate-300 font-semibold cursor-pointer">
                            <input
                              type="checkbox"
                              checked={formData.hostelRequired}
                              onChange={(e) => setFormData({ ...formData, hostelRequired: e.target.checked })}
                              className="w-4 h-4 rounded border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-indigo-600 focus:ring-indigo-500"
                            />
                            Hostel Accommodation Required
                          </label>

                          {formData.hostelRequired && (
                            <div className="grid grid-cols-2 gap-4 pt-2">
                              <div>
                                <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-1">Hostel Block Name</label>
                                <input
                                  type="text"
                                  value={formData.hostelName}
                                  onChange={(e) => setFormData({ ...formData, hostelName: e.target.value })}
                                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-1">Room Number</label>
                                <input
                                  type="text"
                                  value={formData.roomNumber}
                                  onChange={(e) => setFormData({ ...formData, roomNumber: e.target.value })}
                                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="bg-slate-50 dark:bg-slate-950/40 p-5 rounded-2xl border border-slate-300 dark:border-slate-800">
                        <h4 className="text-xs font-bold text-slate-900 dark:text-white mb-4 uppercase tracking-wider">Library & RFID System</h4>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Library Card RFID No</label>
                          <input
                            type="text"
                            value={formData.libraryCardNo}
                            onChange={(e) => setFormData({ ...formData, libraryCardNo: e.target.value })}
                            placeholder="LIB-9988-RFID"
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="border-t border-slate-300/40 dark:border-slate-300 dark:border-slate-800/40 pt-4">
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white mb-4 uppercase tracking-wider">Student Bank Account Details</h4>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Bank Name</label>
                          <input
                            type="text"
                            value={formData.bankName}
                            onChange={(e) => setFormData({ ...formData, bankName: e.target.value })}
                            placeholder="SBI / HDFC / ICICI"
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Account Number</label>
                          <input
                            type="text"
                            value={formData.accountNumber}
                            onChange={(e) => setFormData({ ...formData, accountNumber: e.target.value })}
                            placeholder="123456789012"
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">IFSC Code</label>
                          <input
                            type="text"
                            value={formData.ifscCode}
                            onChange={(e) => setFormData({ ...formData, ifscCode: e.target.value.toUpperCase() })}
                            placeholder="SBIN0001234"
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors font-mono"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 6: Medical Fitness & Declarations */}
                {currentStep === 6 && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Vaccination Status</label>
                        <select
                          value={formData.vaccinationStatus}
                          onChange={(e) => setFormData({ ...formData, vaccinationStatus: e.target.value })}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                        >
                          <option value="Fully Vaccinated">Fully Vaccinated (Double Dose)</option>
                          <option value="Partially Vaccinated">Partially Vaccinated (Single Dose)</option>
                          <option value="Not Vaccinated">Not Vaccinated</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">Admission Status</label>
                        <select
                          value={formData.admissionStatus}
                          onChange={(e) => setFormData({ ...formData, admissionStatus: e.target.value })}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none transition-colors"
                        >
                          <option value="CONFIRMED">CONFIRMED (Admission Completed)</option>
                          <option value="PROVISIONAL">PROVISIONAL (Documents Pending)</option>
                          <option value="PENDING">PENDING</option>
                        </select>
                      </div>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-950/40 p-5 rounded-2xl border border-slate-300 dark:border-slate-800">
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white mb-2 uppercase tracking-wider">Candidate Verification & Compliance</h4>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed mb-4">
                        {isFormMedicalCourse
                          ? "By checking the box below, you verify that all details provided in this NMC medical student registration form (Steps 1 to 5) have been verified against original certificates, NEET rank letters, and eligibility certificates."
                          : "By checking the box below, you verify that all details provided in this student registration form (Steps 1 to 5) have been verified against original academic certificates, qualifying examination marks, and institution enrollment criteria."
                        }
                      </p>
                      <label className="flex items-start gap-3 text-xs text-slate-700 dark:text-slate-300 font-semibold cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={formData.declarationSigned}
                          onChange={(e) => setFormData({ ...formData, declarationSigned: e.target.checked })}
                          className="w-4.5 h-4.5 mt-0.5 rounded border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span>
                          {isFormMedicalCourse
                            ? "I confirm that the applicant's credentials, physical medical fitness, and documents have been checked and verified in compliance with medical university regulations."
                            : "I confirm that the applicant's credentials, academic records, and documents have been verified in compliance with university enrollment regulations."
                          }
                        </span>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Stepper Footer Controls */}
            <div className="flex justify-between items-center border-t border-slate-300 dark:border-slate-800 pt-6 mt-6">
              <button
                type="button"
                onClick={handlePrevStep}
                disabled={currentStep === 1}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-800 hover:bg-slate-200 dark:bg-slate-800 font-bold text-xs text-slate-700 dark:text-slate-300 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              >
                Back
              </button>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-transparent hover:bg-slate-200 dark:bg-slate-800 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-200 transition-colors"
                >
                  Cancel
                </button>
                {currentStep < 6 ? (
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 font-bold text-xs text-slate-900 dark:text-white shadow-md shadow-indigo-600/10 transition-colors"
                  >
                    Next Step
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleFormSubmit}
                    className="px-6 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-700 hover:to-teal-600 font-black text-xs text-slate-900 dark:text-white shadow-lg shadow-emerald-600/20 transition-all"
                  >
                    Save Student Profile
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ════ Student View Drawer ════════════════════════════════════════════ */}
      {viewStudent !== null && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm"
            onClick={() => setViewStudent(null)}
          />

          {/* Slide-over panel */}
          <div className="fixed inset-y-0 right-0 z-[70] w-full max-w-2xl flex flex-col bg-white dark:bg-[#0F172A] border-l border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden animate-slide-in-right text-slate-900 dark:text-white">

            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0F172A]/90 backdrop-blur-md flex-shrink-0">
              <div className="flex items-center gap-4">
                {((viewStudent || students[viewStudentIdx])?.photoUrl || (viewStudent || students[viewStudentIdx] as any)?.photo_url) ? (
                  <img
                    src={(viewStudent || students[viewStudentIdx])?.photoUrl || (viewStudent || students[viewStudentIdx] as any)?.photo_url}
                    alt={viewStudent?.name || students[viewStudentIdx]?.name}
                    className="w-12 h-12 rounded-xl object-cover border-2 border-[#F36C21] shadow-md"
                    onError={(e) => {
                      (e.target as HTMLElement).style.display = 'none';
                      const fb = (e.target as HTMLElement).parentElement?.querySelector('.drawer-avatar-fallback') as HTMLElement;
                      if (fb) fb.style.display = 'flex';
                    }}
                  />
                ) : null}
                <div className={`w-12 h-12 rounded-xl bg-gradient-to-br from-[#F36C21] to-amber-500 flex items-center justify-center text-white font-black text-xl shadow-md drawer-avatar-fallback ${((viewStudent || students[viewStudentIdx])?.photoUrl || (viewStudent || students[viewStudentIdx] as any)?.photo_url) ? 'hidden' : ''}`}>
                  {(viewStudent?.name || students[viewStudentIdx]?.name)?.charAt(0) || '?'}
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900 dark:text-white">
                    {viewStudent?.name || (viewStudent as any)?.student_name || students[viewStudentIdx]?.name || 'Student Detail'}
                  </h2>
                  <p className="text-[11px] text-[#F36C21] font-mono font-bold">
                    {viewStudent?.registrationNo || viewStudent?.registration_no || students[viewStudentIdx]?.registration_no || (students[viewStudentIdx] as any)?.registrationNo || ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {/* Prev / Next */}
                <button
                  disabled={viewStudentIdx <= 0}
                  onClick={() => handleViewNav('prev')}
                  className="w-8 h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:border-[#F36C21] hover:text-[#F36C21] disabled:opacity-30 disabled:cursor-not-allowed transition-all text-sm flex items-center justify-center cursor-pointer shadow-xs"
                  title="Previous Student"
                >‹</button>
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 font-mono">{viewStudentIdx + 1}/{students.length}</span>
                <button
                  disabled={viewStudentIdx >= students.length - 1}
                  onClick={() => handleViewNav('next')}
                  className="w-8 h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:border-[#F36C21] hover:text-[#F36C21] disabled:opacity-30 disabled:cursor-not-allowed transition-all text-sm flex items-center justify-center cursor-pointer shadow-xs"
                  title="Next Student"
                >›</button>
                {/* Print */}
                <button
                  onClick={() => {
                    const s = viewStudent || students[viewStudentIdx];
                    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <title>Student Profile – ${s?.name || ''}</title>
  <style>
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; color: #0f172a; background:#fff; padding:24px 32px; }
    .header { display:flex; align-items:center; gap:20px; border-bottom:3px solid #F36C21; padding-bottom:16px; margin-bottom:20px; }
    .photo { width:90px; height:110px; object-fit:cover; border-radius:10px; border:2px solid #F36C21; flex-shrink:0; }
    .photo-placeholder { width:90px; height:110px; border-radius:10px; background:#FFF4EC; display:flex; align-items:center; justify-content:center; font-size:40px; font-weight:900; color:#F36C21; border:2px solid #F36C21; flex-shrink:0; }
    .college-name { font-size:16px; font-weight:900; color:#F36C21; text-transform:uppercase; letter-spacing:0.02em; }
    .student-name { font-size:22px; font-weight:900; margin:2px 0; color:#0f172a; }
    .reg-no { font-size:12px; color:#475569; font-family:monospace; font-weight:700; }
    .badge { display:inline-block; padding:3px 12px; border-radius:6px; background:#FFF4EC; color:#D9530F; font-size:11px; font-weight:800; margin-top:6px; border:1px solid #F36C21/30; }
    h3 { font-size:11px; font-weight:900; text-transform:uppercase; letter-spacing:0.08em; color:#F36C21; margin:18px 0 8px; border-bottom:1.5px solid #e2e8f0; padding-bottom:4px; }
    .grid { display:grid; grid-template-columns:repeat(3, 1fr); gap:8px 14px; }
    .grid-2 { display:grid; grid-template-columns:repeat(2, 1fr); gap:8px 14px; }
    .field { background:#f8fafc; border:1px solid #e2e8f0; padding:6px 10px; border-radius:8px; }
    .field label { font-size:8.5px; font-weight:800; text-transform:uppercase; color:#64748b; letter-spacing:0.05em; display:block; margin-bottom:2px; }
    .field span { font-size:11.5px; color:#0f172a; font-weight:700; word-break:break-word; }
    .footer { margin-top:24px; border-top:1px solid #e2e8f0; padding-top:10px; display:flex; justify-content:space-between; font-size:9px; color:#94a3b8; font-weight:600; }
    @media print { body { padding:16px 20px; } .field { background:none; } }
  </style>
</head>
<body>
<div class="header">
  ${(s?.photoUrl || s?.photo_url) ? `<img class="photo" src="${s.photoUrl || s.photo_url}" alt="photo"/>` : `<div class="photo-placeholder">${(s?.name || '?').charAt(0)}</div>`}
  <div>
    <div class="college-name">${s?.collegeName || s?.college_name || 'SRMS COLLEGE OF ENGINEERING & TECHNOLOGY'}</div>
    <div class="student-name">${s?.name || ''}</div>
    <div class="reg-no">Reg No: ${s?.registrationNo || s?.registration_no || ''} &nbsp;|&nbsp; Roll No: ${s?.rollNo || s?.rollno || '—'}</div>
    <div class="badge">${s?.courseCode || s?.course_code || ''} &bull; ${formatBatchLabel(s?.batchCode || s?.batch_code || '')} &bull; ${s?.academicSession || s?.academic_session || ''}</div>
  </div>
</div>

<h3>Personal Information</h3>
<div class="grid">
  <div class="field"><label>Gender</label><span>${s?.gender || '—'}</span></div>
  <div class="field"><label>Date of Birth</label><span>${s?.dob || '—'}</span></div>
  <div class="field"><label>Blood Group</label><span>${s?.bloodGroup || '—'}</span></div>
  <div class="field"><label>Aadhaar No</label><span>${s?.aadhaarNo || '—'}</span></div>
  <div class="field"><label>PAN No</label><span>${s?.panNo || '—'}</span></div>
  <div class="field"><label>Mobile</label><span>${s?.mobileNo || '—'}</span></div>
  <div class="field"><label>Alt Mobile</label><span>${s?.alternateMobile || '—'}</span></div>
  <div class="field"><label>Email</label><span>${s?.emailAddress || '—'}</span></div>
  <div class="field"><label>Nationality</label><span>${s?.nationality || '—'}</span></div>
  <div class="field"><label>Religion</label><span>${s?.religion || '—'}</span></div>
  <div class="field"><label>Category</label><span>${s?.categoryCode || '—'}</span></div>
  <div class="field"><label>Domicile</label><span>${s?.domicileState || '—'}</span></div>
</div>

<h3>Academic Details</h3>
<div class="grid">
  <div class="field"><label>College</label><span>${s?.collegeName || s?.college_name || '—'}</span></div>
  <div class="field"><label>Course</label><span>${s?.courseCode || s?.course_code || '—'}</span></div>
  <div class="field"><label>Branch</label><span>${s?.branchName || '—'}</span></div>
  <div class="field"><label>Batch</label><span>${formatBatchLabel(s?.batchCode || s?.batch_code || '-')}</span></div>
  <div class="field"><label>Session</label><span>${s?.academicSession || s?.academic_session || '—'}</span></div>
  <div class="field"><label>Residency</label><span>${s?.residencyType || s?.residency_type || '—'}</span></div>
  <div class="field"><label>Admission Type</label><span>${s?.admissionType || s?.admission_type || '—'}</span></div>
  <div class="field"><label>Admission Status</label><span>${s?.admissionStatus || '—'}</span></div>
  <div class="field"><label>Vaccination</label><span>${s?.vaccinationStatus || '—'}</span></div>
</div>

<h3>Guardian Information</h3>
<div class="grid">
  <div class="field"><label>Father's Name</label><span>${s?.fatherName || '—'}</span></div>
  <div class="field"><label>Father's Mobile</label><span>${s?.fatherMobile || '—'}</span></div>
  <div class="field"><label>Father's Occupation</label><span>${s?.fatherOccupation || '—'}</span></div>
  <div class="field"><label>Mother's Name</label><span>${s?.motherName || '—'}</span></div>
  <div class="field"><label>Mother's Mobile</label><span>${s?.motherMobile || '—'}</span></div>
  <div class="field"><label>Mother's Occupation</label><span>${s?.motherOccupation || '—'}</span></div>
  <div class="field"><label>Guardian Name</label><span>${s?.guardianName || '—'}</span></div>
  <div class="field"><label>Guardian Mobile</label><span>${s?.guardianMobile || '—'}</span></div>
  <div class="field"><label>Guardian Relation</label><span>${s?.guardianRelation || '—'}</span></div>
</div>

<h3>NEET & Qualifications</h3>
<div class="grid">
  <div class="field"><label>NEET Roll No</label><span>${s?.neetRollNo || '—'}</span></div>
  <div class="field"><label>NEET Score</label><span>${s?.neetScore || '—'}</span></div>
  <div class="field"><label>NEET Rank</label><span>${s?.neetRank || '—'}</span></div>
  <div class="field"><label>NEET Percentile</label><span>${s?.neetPercentile || '—'}</span></div>
  <div class="field"><label>10th %</label><span>${s?.tenthPercent || '—'}</span></div>
  <div class="field"><label>10th Board</label><span>${s?.tenthBoard || '—'}</span></div>
  <div class="field"><label>12th %</label><span>${s?.twelfthPercent || '—'}</span></div>
  <div class="field"><label>12th Board</label><span>${s?.twelfthBoard || '—'}</span></div>
  <div class="field"><label>12th PCB %</label><span>${s?.twelfthPcbPercent || '—'}</span></div>
</div>

<h3>Address</h3>
<div class="grid-2">
  <div class="field"><label>Permanent Address</label><span>${s?.permanentAddress || '—'}</span></div>
  <div class="field"><label>Local Address</label><span>${s?.localAddress || '—'}</span></div>
  <div class="field"><label>City</label><span>${s?.city || '—'}</span></div>
  <div class="field"><label>State</label><span>${s?.state || '—'}</span></div>
  <div class="field"><label>PIN Code</label><span>${s?.pincode || '—'}</span></div>
</div>

<h3>Hostel & Bank Details</h3>
<div class="grid">
  <div class="field"><label>Hostel Block</label><span>${s?.hostelBlock || '—'}</span></div>
  <div class="field"><label>Room No</label><span>${s?.roomNo || '—'}</span></div>
  <div class="field"><label>Bank Name</label><span>${s?.bankName || '—'}</span></div>
  <div class="field"><label>Account No</label><span>${s?.accountNo || '—'}</span></div>
  <div class="field"><label>IFSC Code</label><span>${s?.ifscCode || '—'}</span></div>
  <div class="field"><label>Transport Route</label><span>${s?.transportRoute || '—'}</span></div>
</div>

<div class="footer">
  <span>Printed on ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
  <span>MedERP – Student Profile Sheet</span>
</div>
</body>
</html>`;
                    const win = window.open('', '_blank');
                    if (win) {
                      win.document.write(html);
                      win.document.close();
                      setTimeout(() => {
                        win.focus();
                        win.print();
                      }, 250);
                    }
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 bg-[#F36C21] hover:bg-[#E05B10] text-white text-[11px] font-extrabold rounded-xl transition-all shadow-md cursor-pointer"
                  title="Print A4 Profile Sheet"
                >
                  🖨 Print
                </button>
                <button
                  onClick={() => setViewStudent(null)}
                  className="w-8 h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:border-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 dark:hover:text-rose-400 transition-all flex items-center justify-center text-lg cursor-pointer shadow-xs"
                >✕</button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {viewLoading ? (
                <SlideOverSkeleton />
              ) : (
                <>
                  {/* Personal Info Section */}
                  <section>
                    <h3 className="text-[10px] font-black uppercase tracking-widest text-[#F36C21] mb-3 flex items-center gap-2">
                      <span className="w-4 h-0.5 bg-[#F36C21] rounded" /> Personal Information
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {[
                        ['Gender', viewStudent?.gender],
                        ['Date of Birth', viewStudent?.dob],
                        ['Blood Group', viewStudent?.bloodGroup],
                        ['Aadhaar No', viewStudent?.aadhaarNo],
                        ['PAN No', viewStudent?.panNo],
                        ['Mobile', viewStudent?.mobileNo],
                        ['Alt Mobile', viewStudent?.alternateMobile],
                        ['Email', viewStudent?.emailAddress],
                        ['Nationality', viewStudent?.nationality],
                        ['Religion', viewStudent?.religion],
                        ['Category', viewStudent?.categoryCode],
                        ['Domicile', viewStudent?.domicileState],
                      ].map(([label, val]) => (
                        <div key={label as string} className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60 rounded-xl px-3 py-2">
                          <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">{label}</p>
                          <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{val || '—'}</p>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* Academic Info Section */}
                  <section>
                    <h3 className="text-[10px] font-black uppercase tracking-widest text-purple-600 dark:text-purple-400 mb-3 flex items-center gap-2">
                      <span className="w-4 h-0.5 bg-purple-500 rounded" /> Academic Details
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {[
                        ['College', viewStudent?.collegeName || viewStudent?.college_name],
                        ['Course', viewStudent?.courseCode || viewStudent?.course_code],
                        ['Branch', viewStudent?.branchName],
                        ['Batch', formatBatchLabel(viewStudent?.batchCode || viewStudent?.batch_code)],
                        ['Session', viewStudent?.academicSession || viewStudent?.academic_session],
                        ['Residency', viewStudent?.residencyType || viewStudent?.residency_type],
                        ['Admission Type', viewStudent?.admissionType || viewStudent?.admission_type],
                        ['Admission Status', viewStudent?.admissionStatus],
                        ['Vaccination', viewStudent?.vaccinationStatus],
                      ].map(([label, val]) => (
                        <div key={label as string} className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60 rounded-xl px-3 py-2">
                          <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">{label}</p>
                          <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{val || '—'}</p>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* Guardian Info */}
                  <section>
                    <h3 className="text-[10px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400 mb-3 flex items-center gap-2">
                      <span className="w-4 h-0.5 bg-amber-500 rounded" /> Guardian Information
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {[
                        ["Father's Name", viewStudent?.fatherName],
                        ["Father's Mobile", viewStudent?.fatherMobile],
                        ["Father's Occupation", viewStudent?.fatherOccupation],
                        ["Mother's Name", viewStudent?.motherName],
                        ["Mother's Mobile", viewStudent?.motherMobile],
                        ["Mother's Occupation", viewStudent?.motherOccupation],
                        ["Guardian Name", viewStudent?.guardianName],
                        ["Guardian Mobile", viewStudent?.guardianMobile],
                        ["Guardian Relation", viewStudent?.guardianRelation],
                      ].map(([label, val]) => (
                        <div key={label as string} className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60 rounded-xl px-3 py-2">
                          <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">{label}</p>
                          <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{val || '—'}</p>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* NEET & Qualifications */}
                  <section>
                    <h3 className="text-[10px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400 mb-3 flex items-center gap-2">
                      <span className="w-4 h-0.5 bg-emerald-500 rounded" /> NEET & Qualifications
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {[
                        ['NEET Roll No', viewStudent?.neetRollNo],
                        ['NEET Score', viewStudent?.neetScore],
                        ['NEET Rank', viewStudent?.neetRank],
                        ['NEET Percentile', viewStudent?.neetPercentile],
                        ['10th %', viewStudent?.tenthPercent],
                        ['10th Board', viewStudent?.tenthBoard],
                        ['12th %', viewStudent?.twelfthPercent],
                        ['12th Board', viewStudent?.twelfthBoard],
                        ['12th PCB %', viewStudent?.twelfthPcbPercent],
                      ].map(([label, val]) => (
                        <div key={label as string} className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60 rounded-xl px-3 py-2">
                          <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">{label}</p>
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">{val || '—'}</p>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* Address */}
                  <section>
                    <h3 className="text-[10px] font-black uppercase tracking-widest text-rose-600 dark:text-rose-400 mb-3 flex items-center gap-2">
                      <span className="w-4 h-0.5 bg-rose-500 rounded" /> Address
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {[
                        ['Permanent Address', viewStudent?.permanentAddress],
                        ['Local Address', viewStudent?.localAddress],
                        ['City', viewStudent?.city],
                        ['State', viewStudent?.state],
                        ['PIN Code', viewStudent?.pincode],
                      ].map(([label, val]) => (
                        <div key={label as string} className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60 rounded-xl px-3 py-2">
                          <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">{label}</p>
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">{val || '—'}</p>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* Hostel & Bank */}
                  <section>
                    <h3 className="text-[10px] font-black uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-3 flex items-center gap-2">
                      <span className="w-4 h-0.5 bg-cyan-500 rounded" /> Hostel & Bank Details
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {[
                        ['Hostel Block', viewStudent?.hostelBlock],
                        ['Room No', viewStudent?.roomNo],
                        ['Bank Name', viewStudent?.bankName],
                        ['Account No', viewStudent?.accountNo],
                        ['IFSC Code', viewStudent?.ifscCode],
                        ['Transport Route', viewStudent?.transportRoute],
                      ].map(([label, val]) => (
                        <div key={label as string} className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60 rounded-xl px-3 py-2">
                          <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">{label}</p>
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">{val || '—'}</p>
                        </div>
                      ))}
                    </div>
                  </section>
                </>
              )}
            </div>

            {/* Footer */}
            <div className="flex-shrink-0 px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90 flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                Student {viewStudentIdx + 1} of {students.length}
              </span>
              <div className="flex gap-2">
                <button
                  disabled={viewStudentIdx <= 0}
                  onClick={() => handleViewNav('prev')}
                  className="px-3.5 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-bold rounded-xl disabled:opacity-30 disabled:cursor-not-allowed transition-all cursor-pointer shadow-xs"
                >← Previous</button>
                <button
                  disabled={viewStudentIdx >= students.length - 1}
                  onClick={() => handleViewNav('next')}
                  className="px-3.5 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-bold rounded-xl disabled:opacity-30 disabled:cursor-not-allowed transition-all cursor-pointer shadow-xs"
                >Next →</button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ─── MODAL FOR LIVE SYNC WITH SRMS ERP PORTAL ─── */}
      {isSyncModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="relative w-full max-w-3xl overflow-hidden shadow-2xl rounded-3xl bg-white dark:bg-[#1B1E28] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 flex flex-col max-h-[92vh]">

            {/* Header Ribbon */}
            <div className="bg-[#11141A] dark:bg-slate-900 text-white px-6 py-4.5 flex items-center justify-between border-b border-slate-800 shadow-md shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-orange-500/20 text-[#F36C21] flex items-center justify-center text-xl border border-orange-500/30">
                  ⚡
                </div>
                <div>
                  <h2 className="text-sm sm:text-base font-extrabold tracking-wide uppercase">
                    SYNC STUDENTS WITH SRMS ERP PORTAL API
                  </h2>
                  <p className="text-[11px] text-white/80 font-medium">
                    Fetch live student records from GetColgWiseStudDt2, auto-link photo URLs, and sync to PostgreSQL.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsSyncModalOpen(false)}
                className="p-2 rounded-xl bg-white/10 text-white/80 hover:text-white hover:bg-rose-500/80 transition-all cursor-pointer"
                title="Close Sync Modal"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto">

              {/* ══════════════════════════════════════════════════════════ */}
              {/* SECTION 1: ACADEMIC PROGRAM & COHORT DROPDOWNS             */}
              {/* ══════════════════════════════════════════════════════════ */}
              <div className="p-4 rounded-2xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200/80 dark:border-indigo-800/80 space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold text-indigo-950 dark:text-indigo-200 uppercase text-xs tracking-wider flex items-center gap-1.5">
                      <span>🎯</span> 1. Select Academic Program &amp; Cohort
                    </span>
                  </div>
                  {loadingSyncMetadata && (
                    <span className="text-[10px] font-bold text-[#5B4BFF] animate-pulse flex items-center gap-1">
                      <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
                      </svg>
                      Loading catalog...
                    </span>
                  )}
                </div>

                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Select your Course, Batch, and Branch from the dropdowns. The JSON payload below is automatically generated with the exact system codes.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {/* 1. Target College */}
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-[10px] font-black uppercase text-slate-700 dark:text-slate-300 tracking-wider flex items-center justify-between">
                      <span>1. Target Institution / College (colgcd) *</span>
                      <span className="text-[9px] text-[#F36C21] font-bold">Live DB Schema Switch</span>
                    </label>
                    <select
                      value={syncColgCd}
                      onChange={(e) => handleSyncCollegeChange(e.target.value)}
                      disabled={syncing}
                      className="w-full h-10 px-3 text-xs font-bold rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#5B4BFF] text-slate-900 dark:text-white cursor-pointer shadow-xs"
                    >
                      {SRMS_STUDENT_COLLEGE_OPTIONS.map((opt) => (
                        <option key={opt.colg_cd} value={opt.colg_cd}>
                          🏛️ {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 2. Course Program */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-700 dark:text-slate-300 tracking-wider">
                      2. Course Program (coursecd) *
                    </label>
                    <select
                      value={syncCourseCd}
                      onChange={(e) => handleSyncCourseChange(e.target.value)}
                      disabled={syncing}
                      className="w-full h-10 px-3 text-xs font-bold rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#5B4BFF] text-slate-900 dark:text-white cursor-pointer shadow-xs"
                    >
                      {syncCoursesList.length > 0 ? (
                        syncCoursesList.map((c) => (
                          <option key={c.code} value={c.code}>
                            🎓 [#{c.code}] {c.name}
                          </option>
                        ))
                      ) : (
                        SRMS_STUDENT_COURSE_OPTIONS.map((opt) => (
                          <option key={opt.course_cd} value={opt.course_cd}>
                            🎓 {opt.label}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  {/* 3. Academic Batch */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-700 dark:text-slate-300 tracking-wider flex items-center justify-between">
                      <span>3. Academic Batch (batchcd) *</span>
                      <span className="text-[9px] text-[#5B4BFF] font-bold">Auto-Coded</span>
                    </label>
                    <select
                      value={syncBatchCd}
                      onChange={(e) => handleSyncBatchChange(e.target.value)}
                      disabled={syncing}
                      className="w-full h-10 px-3 text-xs font-bold rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#5B4BFF] text-slate-900 dark:text-white cursor-pointer shadow-xs"
                    >
                      {syncBatchesList.length > 0 ? (
                        syncBatchesList.map((b, idx) => (
                          <option key={b.batch_cd || idx} value={b.batch_cd}>
                            📅 {b.label}
                          </option>
                        ))
                      ) : (
                        SRMS_STUDENT_BATCH_OPTIONS.map((opt) => (
                          <option key={opt.batch_cd} value={opt.batch_cd}>
                            📅 {opt.label}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  {/* 4. Branch */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-700 dark:text-slate-300 tracking-wider">
                      4. Department Branch (branchcd) *
                    </label>
                    <select
                      value={syncBranchCd}
                      onChange={(e) => handleSyncBranchChange(e.target.value)}
                      disabled={syncing}
                      className="w-full h-10 px-3 text-xs font-bold rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#5B4BFF] text-slate-900 dark:text-white cursor-pointer shadow-xs"
                    >
                      {syncBranchesList.length > 0 ? (
                        syncBranchesList.map((br, idx) => (
                          <option key={br.branch_cd || idx} value={br.branch_cd}>
                            🏢 {br.label}
                          </option>
                        ))
                      ) : (
                        SRMS_STUDENT_BRANCH_OPTIONS.map((opt) => (
                          <option key={opt.branch_cd} value={opt.branch_cd}>
                            🏢 {opt.label}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  {/* 5. Session */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-700 dark:text-slate-300 tracking-wider">
                      5. Academic Session (sessioncd) *
                    </label>
                    <select
                      value={syncSessionCd}
                      onChange={(e) => handleSyncSessionChange(e.target.value)}
                      disabled={syncing}
                      className="w-full h-10 px-3 text-xs font-bold rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#5B4BFF] text-slate-900 dark:text-white cursor-pointer shadow-xs"
                    >
                      {syncSessionsList.map((opt) => (
                        <option key={opt.session_cd} value={opt.session_cd}>
                          ⏳ {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 6. Student Status (arrstdsts) - Fixed to '1' Active Only */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-700 dark:text-slate-300 tracking-wider">
                      6. Student Status (arrstdsts)
                    </label>
                    <div className="w-full h-10 px-3 text-xs font-bold rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 flex items-center justify-between shadow-xs">
                      <span>Active Only (Code &apos;1&apos;)</span>
                      <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-[9px] font-black uppercase tracking-wider">
                        Fixed
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* ══════════════════════════════════════════════════════════ */}
              {/* SECTION 2: LIVE GENERATED JSON PAYLOAD & SPECIFICATIONS    */}
              {/* ══════════════════════════════════════════════════════════ */}
              <div className="p-4 rounded-2xl bg-orange-50/70 dark:bg-orange-950/20 border border-orange-200/80 dark:border-orange-900/50 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold text-orange-950 dark:text-orange-300 uppercase text-[10px] tracking-wider">
                      2. Generated JSON Payload (Live Preview)
                    </span>
                    <span className="px-2 py-0.5 rounded font-mono text-[9px] bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 font-bold">
                      Ready for Sync
                    </span>
                  </div>

                  {/* Pencil Edit Button on Corner */}
                  <button
                    type="button"
                    onClick={() => {
                      const next = !isEditingEndpoint;
                      setIsEditingEndpoint(next);
                      if (next && !customPayloadText) {
                        setCustomPayloadText(JSON.stringify(buildCurrentPayload(), null, 2));
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold flex items-center gap-1.5 transition-all cursor-pointer ${isEditingEndpoint
                      ? 'bg-[#F36C21] text-white shadow-xs'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:border-[#F36C21] hover:text-[#F36C21]'
                      }`}
                    title="Edit URL & Payload directly"
                  >
                    <span>✏️</span>
                    <span>{isEditingEndpoint ? 'Lock / Done' : 'Edit Raw JSON'}</span>
                  </button>
                </div>

                {/* URL and Payload display or edit mode */}
                {isEditingEndpoint ? (
                  <div className="space-y-3 pt-1">
                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase text-slate-700 dark:text-slate-300 tracking-wider">
                        Endpoint URL
                      </label>
                      <input
                        type="text"
                        value={syncEndpointUrl}
                        onChange={(e) => setSyncEndpointUrl(e.target.value)}
                        className="w-full h-9 px-3 text-[11px] font-mono rounded-xl bg-white dark:bg-slate-900 border border-[#F36C21]/60 text-slate-900 dark:text-white focus:outline-none focus:border-[#F36C21]"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-black uppercase text-slate-700 dark:text-slate-300 tracking-wider">
                          Custom JSON Payload
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const standard = JSON.stringify(buildCurrentPayload(), null, 2);
                            setCustomPayloadText(standard);
                          }}
                          className="text-[9px] text-[#F36C21] font-bold underline hover:text-[#E05C12] cursor-pointer"
                        >
                          Reset from Dropdowns
                        </button>
                      </div>
                      <textarea
                        rows={6}
                        value={customPayloadText}
                        onChange={(e) => setCustomPayloadText(e.target.value)}
                        className="w-full p-2.5 text-[11px] font-mono rounded-xl bg-white dark:bg-slate-900 border border-[#F36C21]/60 text-slate-900 dark:text-white focus:outline-none focus:border-[#F36C21]"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="font-mono text-[11px] text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5 shadow-xs">
                    <div className="flex items-center justify-between text-[10px] text-slate-500 pb-1 border-b border-slate-100 dark:border-slate-800">
                      <span>Endpoint: <strong className="text-slate-700 dark:text-slate-300 font-mono">FeeAdmin/GetColgWiseStudDt2</strong></span>
                      <span className="text-emerald-600 font-bold">Auto-Generated</span>
                    </div>
                    <pre className="text-emerald-700 dark:text-emerald-400 font-bold text-[11px] leading-relaxed overflow-x-auto whitespace-pre-wrap">
                      {customPayloadText || JSON.stringify(buildCurrentPayload(), null, 2)}
                    </pre>
                  </div>
                )}

                {/* 4 Feature Badges */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[11px]">
                  <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
                    <span className="block text-[9px] text-slate-400 uppercase font-black">Target API</span>
                    <span className="font-bold text-[#5B4BFF] font-mono text-[10px]">GetColgWiseStudDt2</span>
                  </div>
                  <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
                    <span className="block text-[9px] text-slate-400 uppercase font-black">Photo URLs</span>
                    <span className="font-bold text-emerald-600">Auto Linked (.JPG)</span>
                  </div>
                  <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
                    <span className="block text-[9px] text-slate-400 uppercase font-black">Name Casing</span>
                    <span className="font-bold text-[#F36C21]">Title Case</span>
                  </div>
                  <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
                    <span className="block text-[9px] text-slate-400 uppercase font-black">Storage</span>
                    <span className="font-bold text-indigo-600">PostgreSQL</span>
                  </div>
                </div>
              </div>

              {/* Sync Result Summary Banner if completed */}
              {syncResult && (
                <div
                  className={`p-4.5 rounded-2xl border ${syncResult.success ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-rose-500/10 border-rose-500/30'
                    } space-y-2 animate-fade-in`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-lg">{syncResult.success ? '🎉' : '❌'}</span>
                    <h4
                      className={`text-xs font-black ${syncResult.success ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                        }`}
                    >
                      {syncResult.message}
                    </h4>
                  </div>
                  {syncResult.success && (
                    <div className="space-y-2 pt-1">
                      <div className="grid grid-cols-3 gap-2 text-center text-xs">
                        <div className="p-2 rounded-xl bg-white dark:bg-slate-900 shadow-xs border border-slate-200 dark:border-slate-800">
                          <span className="block text-[9px] text-slate-400 uppercase font-black">Students Synced</span>
                          <span className="font-black text-slate-900 dark:text-white text-sm">{syncResult.count}</span>
                        </div>
                        <div className="p-2 rounded-xl bg-white dark:bg-slate-900 shadow-xs border border-slate-200 dark:border-slate-800">
                          <span className="block text-[9px] text-slate-400 uppercase font-black">Photo URLs Linked</span>
                          <span className="font-black text-emerald-600 text-sm">{syncResult.count}</span>
                        </div>
                        <div className="p-2 rounded-xl bg-white dark:bg-slate-900 shadow-xs border border-slate-200 dark:border-slate-800">
                          <span className="block text-[9px] text-slate-400 uppercase font-black">Database Target</span>
                          <span className="font-black text-[#F36C21] text-sm">PostgreSQL</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setIsSyncModalOpen(false);
                          setTimeout(() => {
                            const el = document.getElementById('student-cohort-table-section');
                            if (el) el.scrollIntoView({ behavior: 'smooth' });
                          }, 150);
                        }}
                        className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-md shadow-emerald-500/20 flex items-center justify-center gap-2 cursor-pointer transition-all hover:scale-[1.01]"
                      >
                        <span>👉</span>
                        <span>View Synced Students in Table ({syncResult.count} Students Ready)</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Footer Action Buttons */}
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#E7EAF3] dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsSyncModalOpen(false)}
                  disabled={syncing}
                  className="px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs border border-slate-300 dark:border-slate-700 transition-all cursor-pointer"
                >
                  Close
                </button>
                {syncResult?.success ? (
                  <button
                    type="button"
                    onClick={() => {
                      setIsSyncModalOpen(false);
                      setTimeout(() => {
                        const el = document.getElementById('student-cohort-table-section');
                        if (el) el.scrollIntoView({ behavior: 'smooth' });
                      }, 150);
                    }}
                    className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-extrabold text-xs shadow-lg shadow-emerald-500/25 transition-all hover:scale-[1.02] active:scale-[0.98] flex items-center gap-2 cursor-pointer"
                  >
                    <span>👥</span>
                    <span>Done! View Students in Table ({syncResult.count})</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleExecuteStudentSync()}
                    disabled={syncing}
                    className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#F36C21] to-[#FF8C42] hover:from-[#E05C12] hover:to-[#F36C21] text-white font-extrabold text-xs shadow-lg shadow-orange-500/20 transition-all hover:scale-[1.02] active:scale-[0.98] flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {syncing ? (
                      <>
                        <svg className="animate-spin -ml-1 mr-1 h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg>
                        <span>Syncing from SRMS Portal...</span>
                      </>
                    ) : (
                      <>
                        <span>⚡</span>
                        <span>Start Sync Process</span>
                      </>
                    )}
                  </button>
                )}
              </div>

            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* EXCEL / CSV STUDENT BULK IMPORT MODAL POPUP                    */}
      {/* ══════════════════════════════════════════════════════════════ */}
      {isExcelImportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-[#1E293B] border border-[#E7EAF3] dark:border-slate-700/80 rounded-[24px] shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-scale-up">

            {/* Header */}
            <div className="p-6 border-b border-[#E7EAF3] dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-emerald-600/10 via-teal-500/5 to-transparent">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center text-xl shadow-lg shadow-emerald-500/20">
                  📊
                </div>
                <div>
                  <h3 className="text-base font-black text-[#1B1E28] dark:text-white">
                    Bulk Import Students (Excel / CSV)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                    Upload batches of student enrollments with automatic PostgreSQL schema isolation & verification
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsExcelImportModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1 text-xs">

              {/* 1. Destination & Default Assignment Controls */}
              <div className="p-4.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <label className="text-xs font-extrabold uppercase text-[#1B1E28] dark:text-white tracking-wider">
                      1. Target College & Default Academic Assignment
                    </label>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                      Rows without explicit course/branch/batch will inherit these active selections.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadStudentSampleFormat}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 font-extrabold text-[11px] border border-emerald-300 dark:border-emerald-700 shrink-0 transition-all cursor-pointer shadow-xs"
                  >
                    <span>📥</span>
                    <span>Download Sample Template</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                  {/* College */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase">Target College (colg_cd) *</label>
                    <select
                      value={importTargetCollege}
                      onChange={async (e) => {
                        const newColg = e.target.value;
                        setImportTargetCollege(newColg);
                        const foundCol = colleges.find(c => c.code === newColg || c.colg_cd === newColg || c.slug === newColg || c.id === newColg);
                        if (foundCol?.slug) {
                          const tData = await loadTenantData(foundCol.slug);
                          setAllCourses(tData.courses || []);
                          setAllBranches(tData.branches || []);
                          setAllBatches(tData.batches || []);
                          if (tData.courses && tData.courses.length > 0) {
                            const firstCourse = tData.courses[0].course_cd || tData.courses[0].code;
                            setImportTargetCourse(firstCourse);
                            const brs = (tData.branches || []).filter((b: any) => !b.course_cd || String(b.course_cd) === String(firstCourse));
                            setImportTargetBranch(brs[0]?.branch_cd || brs[0]?.code || tData.branches?.[0]?.branch_cd || '1');
                          }
                          if (tData.batches && tData.batches.length > 0) {
                            setImportTargetBatch(tData.batches[0].batch_cd || tData.batches[0].code || '2025');
                          }
                        }
                      }}
                      className="w-full h-9 px-2.5 text-xs font-bold rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-emerald-500 text-slate-900 dark:text-white cursor-pointer"
                    >
                      {colleges && colleges.length > 0 ? (
                        colleges.map((col) => (
                          <option key={col.id || col.slug || col.code} value={col.code || col.colg_cd || col.slug || col.id}>
                            {`[#${col.code || col.colg_cd || col.slug}] ${col.name}`}
                          </option>
                        ))
                      ) : (
                        <option value={importTargetCollege}>[#{importTargetCollege}] Active Institution</option>
                      )}
                    </select>
                  </div>

                  {/* Course */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase">Default Course (course_cd) *</label>
                    <select
                      value={importTargetCourse}
                      onChange={(e) => {
                        const newCourse = e.target.value;
                        setImportTargetCourse(newCourse);
                        const brs = allBranches.filter((b) => !b.course_cd || String(b.course_cd) === String(newCourse));
                        if (brs.length > 0) {
                          setImportTargetBranch(brs[0].branch_cd || brs[0].code || '1');
                        }
                      }}
                      className="w-full h-9 px-2.5 text-xs font-bold rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-emerald-500 text-slate-900 dark:text-white cursor-pointer"
                    >
                      {allCourses && allCourses.length > 0 ? (
                        allCourses.map((crs) => (
                          <option key={crs.id || crs.course_cd || crs.code} value={crs.course_cd || crs.code}>
                            {`[#${crs.course_cd || crs.code}] ${crs.name}`}
                          </option>
                        ))
                      ) : (
                        <option value="1">[#1] Core Academic Course</option>
                      )}
                    </select>
                  </div>

                  {/* Branch */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase">Default Branch (branch_cd) *</label>
                    {(() => {
                      const matchingBranches = allBranches.filter(
                        (b) => !b.course_cd || String(b.course_cd) === String(importTargetCourse)
                      );
                      const brList = matchingBranches.length > 0 ? matchingBranches : allBranches;
                      return (
                        <select
                          value={importTargetBranch}
                          onChange={(e) => setImportTargetBranch(e.target.value)}
                          className="w-full h-9 px-2.5 text-xs font-bold rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-emerald-500 text-slate-900 dark:text-white cursor-pointer"
                        >
                          {brList && brList.length > 0 ? (
                            brList.map((br) => (
                              <option key={br.id || br.branch_cd || br.code} value={br.branch_cd || br.code}>
                                {`[#${br.branch_cd || br.code}] ${br.name}`}
                              </option>
                            ))
                          ) : (
                            <option value="1">[#1] Core Branch</option>
                          )}
                        </select>
                      );
                    })()}
                  </div>

                  {/* Batch */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase">Default Batch (batch_cd) *</label>
                    <select
                      value={importTargetBatch}
                      onChange={(e) => setImportTargetBatch(e.target.value)}
                      className="w-full h-9 px-2.5 text-xs font-bold rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-emerald-500 text-slate-900 dark:text-white cursor-pointer"
                    >
                      {allBatches && allBatches.length > 0 ? (
                        allBatches.map((bat) => (
                          <option key={bat.id || bat.batch_cd || bat.code} value={bat.batch_cd || bat.code}>
                            {`[#${bat.batch_cd || bat.code}] ${bat.code || bat.year} Batch`}
                          </option>
                        ))
                      ) : (
                        <>
                          <option value="2025">[#2025] 2025 Batch</option>
                          <option value="2024">[#2024] 2024 Batch</option>
                          <option value="2023">[#2023] 2023 Batch</option>
                        </>
                      )}
                    </select>
                  </div>
                </div>
              </div>

              {/* 2. File Dropzone Area */}
              <div className="space-y-2">
                <label className="text-xs font-extrabold uppercase text-[#1B1E28] dark:text-white tracking-wider">
                  2. Select Spreadsheet File (.csv / .xlsx / .xls)
                </label>

                <div className="relative border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500 dark:hover:border-emerald-500 rounded-2xl p-6 text-center transition-all bg-slate-50/50 dark:bg-slate-900/30">
                  <input
                    type="file"
                    accept=".csv, .xlsx, .xls, text/csv, text/plain"
                    onChange={handleStudentFileSelect}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                  <div className="space-y-2 pointer-events-none">
                    <div className="w-12 h-12 mx-auto rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-xl font-bold">
                      📁
                    </div>
                    {importFileName ? (
                      <div>
                        <p className="font-extrabold text-emerald-600 dark:text-emerald-400 text-sm">
                          Selected File: {importFileName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                          {importParsedRows.length} student records parsed and ready for verification
                        </p>
                      </div>
                    ) : (
                      <div>
                        <p className="font-bold text-slate-800 dark:text-slate-200">
                          Click to browse or drag & drop your Excel/CSV file here
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-1">
                          Supported columns: registration_no, roll_no, first_name, last_name, email, phone, gender, dob, blood_group, father_name, address, city
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* 3. Live Preview of Parsed Rows */}
              {importParsedRows.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-extrabold uppercase text-[#1B1E28] dark:text-white tracking-wider">
                        3. Records Preview ({importParsedRows.length} Rows)
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-bold text-[10px]">
                        ✓ {importParsedRows.filter((r) => r.isValid).length} Valid
                      </span>
                      {importParsedRows.some((r) => !r.isValid) && (
                        <span className="px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 font-bold text-[10px]">
                          ✕ {importParsedRows.filter((r) => !r.isValid).length} Incomplete
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Showing up to first 25 records
                    </span>
                  </div>

                  <div className="border border-[#E7EAF3] dark:border-slate-800 rounded-xl overflow-hidden max-h-60 overflow-y-auto">
                    <table className="w-full text-left text-[11px] border-collapse">
                      <thead className="bg-slate-100/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 sticky top-0 font-bold uppercase text-[9px] tracking-wider">
                        <tr>
                          <th className="p-2.5 pl-4">Reg No / Roll</th>
                          <th className="p-2.5">Student Name</th>
                          <th className="p-2.5">Course & Branch</th>
                          <th className="p-2.5">Batch</th>
                          <th className="p-2.5">Contact</th>
                          <th className="p-2.5">Parent</th>
                          <th className="p-2.5 pr-4 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E7EAF3] dark:divide-slate-800 font-medium">
                        {importParsedRows.slice(0, 25).map((r, i) => (
                          <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="p-2.5 pl-4 font-mono font-bold text-slate-800 dark:text-white">
                              {r.registrationNo || <span className="text-[#5B4BFF]">[Auto]</span>}
                              {r.rollNo ? <span className="text-slate-400 font-normal"> (#{r.rollNo})</span> : ''}
                            </td>
                            <td className="p-2.5 font-bold text-slate-900 dark:text-white">
                              {r.name}
                            </td>
                            <td className="p-2.5 text-slate-700 dark:text-slate-300">
                              <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold text-[9px]">
                                Crs {r.courseCode} / Br {r.branchId}
                              </span>
                            </td>
                            <td className="p-2.5 font-mono text-slate-600 dark:text-slate-400 font-bold">
                              {r.batchCode}
                            </td>
                            <td className="p-2.5 font-mono text-slate-500 dark:text-slate-400 text-[10px]">
                              {r.mobileNumber || r.emailAddress || '—'}
                            </td>
                            <td className="p-2.5 text-slate-600 dark:text-slate-400 text-[10px]">
                              {r.fatherName || '—'}
                            </td>
                            <td className="p-2.5 pr-4 text-right">
                              {r.isValid ? (
                                <span className="text-emerald-600 font-bold text-[10px]">🟢 Ready</span>
                              ) : (
                                <span className="text-red-600 font-bold text-[10px]">🔴 Incomplete</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 4. Import Results Banner */}
              {importResult && (
                <div
                  className={`p-4 rounded-2xl border ${importResult.success
                    ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                    : 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800'
                    } space-y-2 animate-fade-in`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-lg">{importResult.success ? '🎉' : '⚠️'}</span>
                    <h4 className="text-xs font-black text-slate-900 dark:text-white">
                      Bulk Import Process Completed
                    </h4>
                  </div>
                  <div className="grid grid-cols-4 gap-2 pt-1 text-center text-xs">
                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 shadow-xs border border-slate-200 dark:border-slate-800">
                      <span className="block text-[9px] text-slate-400 uppercase font-black">Total Processed</span>
                      <span className="font-black text-slate-900 dark:text-white">{importResult.total}</span>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 shadow-xs border border-slate-200 dark:border-slate-800">
                      <span className="block text-[9px] text-emerald-600 uppercase font-black">New Students Created</span>
                      <span className="font-black text-emerald-600">{importResult.createdCount}</span>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 shadow-xs border border-slate-200 dark:border-slate-800">
                      <span className="block text-[9px] text-blue-600 uppercase font-black">Existing Updated</span>
                      <span className="font-black text-blue-600">{importResult.updatedCount}</span>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 shadow-xs border border-slate-200 dark:border-slate-800">
                      <span className="block text-[9px] text-red-500 uppercase font-black">Failed / Skipped</span>
                      <span className="font-black text-red-500">{importResult.failedCount}</span>
                    </div>
                  </div>
                </div>
              )}

            </div>

            {/* Footer Actions */}
            <div className="p-4 px-6 border-t border-[#E7EAF3] dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-900/50">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                💡 Tip: Imported students can be edited anytime via the 6-step wizard or batch-linked via Phase & Group Linker.
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setIsExcelImportModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-slate-200/60 dark:bg-slate-800 transition-colors cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleExecuteBulkStudentImport}
                  disabled={importingBulk || !importParsedRows.length}
                  className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-extrabold text-xs shadow-lg shadow-emerald-500/20 transition-all hover:scale-[1.02] active:scale-[0.98] flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {importingBulk ? (
                    <>
                      <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin inline-block" />
                      <span>Importing & Saving to PostgreSQL...</span>
                    </>
                  ) : (
                    <>
                      <span>🚀</span>
                      <span>Import & Upsert {importParsedRows.length} Students</span>
                    </>
                  )}
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Admin Bulk Student Delete Confirmation Modal */}
      {isDeleteConfirmOpen && isAdminRole && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 rounded-[22px] max-w-lg w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#F04438]/10 text-[#F04438] flex items-center justify-center text-xl shrink-0">
                  🗑️
                </div>
                <div>
                  <h3 className="text-base font-black text-[#1B1E28] dark:text-white">
                    Confirm Bulk Student Deletion
                  </h3>
                  <p className="text-xs font-semibold text-[#4E5969] dark:text-slate-400">
                    Admin Database Cleanup & SRMS Re-Sync Preparation
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isBulkDeleting && setIsDeleteConfirmOpen(false)}
                disabled={isBulkDeleting}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/70 border border-[#E7EAF3] dark:border-slate-700 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#4E5969] dark:text-slate-400">Records Selected for Deletion:</span>
                <span className="px-2.5 py-0.5 rounded-full bg-[#F04438] text-white font-black">
                  {selectedStudentIds.length} Student{selectedStudentIds.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="text-[11px] text-[#4E5969] dark:text-slate-300 font-medium leading-relaxed">
                Active Filter Scope:{' '}
                <strong className="text-[#1B1E28] dark:text-white">
                  {selectedCollege !== 'all'
                    ? colleges.find((c) => c.code === selectedCollege || c.id === selectedCollege || c.slug === selectedCollege)?.name || selectedCollege
                    : 'All Colleges'}
                  {selectedCourse !== 'all'
                    ? ` • ${filterCourses.find((c) => c.course_cd === selectedCourse || c.code === selectedCourse || c.id === selectedCourse)?.name || selectedCourse}`
                    : ''}
                  {selectedBranch !== 'all'
                    ? ` • ${displayedFilterBranches.find((b) => b.branch_cd === selectedBranch || b.code === selectedBranch || b.id === selectedBranch)?.name || selectedBranch}`
                    : ''}
                  {selectedBatch !== 'all'
                    ? ` • Batch ${displayedFilterBatches.find((b) => b.batch_cd === selectedBatch || b.code === selectedBatch || String(b.year) === selectedBatch)?.year || selectedBatch}`
                    : ''}
                </strong>
              </div>
              <p className="text-[11px] text-[#F04438] font-semibold pt-1">
                This permanently removes the selected wrong-fed student profiles and linked enrollment records from PostgreSQL so you can re-fetch fresh data college-, course-, branch-, and batch-wise via Sync SRMS.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => setIsDeleteConfirmOpen(false)}
                disabled={isBulkDeleting}
                className="px-4 py-2 rounded-xl text-xs font-bold border border-[#E7EAF3] dark:border-slate-700 text-[#4E5969] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteBulkDelete}
                disabled={isBulkDeleting}
                className="px-5 py-2.5 rounded-xl bg-[#F04438] hover:bg-red-700 text-white text-xs font-black shadow-lg shadow-red-500/20 flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isBulkDeleting ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin inline-block" />
                    <span>Deleting {selectedStudentIds.length} Records...</span>
                  </>
                ) : (
                  <>
                    <span>🗑️</span>
                    <span>Delete {selectedStudentIds.length} Student{selectedStudentIds.length === 1 ? '' : 's'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slide-in animation */}
      <style dangerouslySetInnerHTML={{
        __html: `
        @keyframes slide-in-right {
          from { transform: translateX(100%); opacity: 0; }
          to   { transform: translateX(0);    opacity: 1; }
        }
        .animate-slide-in-right { animation: slide-in-right 0.28s cubic-bezier(0.22,1,0.36,1); }
      ` }} />

    </div>

  );
}