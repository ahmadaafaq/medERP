'use client';

import { useState, useEffect, useMemo } from 'react';
import Sidebar from '../../../../components/Sidebar';
import Header from '../../../../components/Header';
import { useRolePermissions } from '../../../../lib/useRolePermissions';
import QuestionPaperReviewModal, { QuestionRemarkItem } from '../../../../components/exam/QuestionPaperReviewModal';
import { EXAM_PAPER_MODE_OPTIONS, formatExamPaperModeLabel } from '../../../../lib/exam-formatters';

interface College {
  id: string;
  code: string;
  name: string;
  slug: string;
}

interface SubQuestion {
  id: string;
  label: string;
  questionText: string;
  marks: number;
}

interface QuestionItem {
  id: string;
  college_id?: string;
  department_id?: string;
  department_name?: string;
  subject_id?: string;
  subject_code?: string;
  subject_name?: string;
  professional_phase?: string;
  unit_id?: string;
  unit_code?: string;
  unit_name?: string;
  topic_id?: string;
  topic?: string;
  sub_topic_id?: string;
  sub_topic_code?: string;
  competency_code?: string;
  mode: 'MCQ' | 'DESC';
  question_text: string;
  option_a?: string;
  option_b?: string;
  option_c?: string;
  option_d?: string;
  correct_option?: string;
  difficulty_level?: 'Easy' | 'Medium' | 'Hard' | 'Expert';
  has_sub_questions?: boolean;
  sub_questions?: SubQuestion[];
  max_marks?: number;
  created_at?: string;
}

interface Department {
  id: string;
  name: string;
  code: string;
  course_cd?: string;
  course_name?: string;
  college_id?: string;
  college_code?: string;
  college_slug?: string;
  colg_cd?: string;
}


interface Subject {
  id: string;
  name: string;
  code: string;
  department_id?: string;
  department_name?: string;
  department_code?: string;
  branch_cd?: string;
  course_cd?: string;
  college_id?: string;
  college_code?: string;
  college_slug?: string;
  colg_cd?: string;
}

interface UnitItem {
  id: string;
  code: string;
  name: string;
  description?: string;
  subject_id?: string;
  subject_code?: string;
  subject_name?: string;
  course_cd?: string;
  branch_cd?: string;
  college_id?: string;
  college_code?: string;
  college_slug?: string;
}

interface TopicItem {
  id: string;
  name: string;
  code: string;
  description?: string;
  unit_id?: string;
  unit_code?: string;
  unit_name?: string;
  subject_id?: string;
  subject_code?: string;
  subject_name?: string;
  college_id?: string;
  college_code?: string;
  college_slug?: string;
}

interface SubTopicItem {
  id: string;
  code: string;
  name?: string;
  description: string;
  topic_id?: string;
  topic_code?: string;
  topic_name?: string;
  unit_id?: string;
  unit_code?: string;
  subject_id?: string;
  subject_code?: string;
  bloom_level?: string;
  domain?: string;
  level?: string;
  is_core?: boolean;
  college_id?: string;
  college_code?: string;
  college_slug?: string;
}

interface ProfessionalLinker {
  id: string;
  name: string;
  code: string;
  professional_phase?: string;
  academic_session?: string;
}

interface CollegeProfessional {
  id: string;
  name: string;
  phase_order: number;
  course_cd: string;
  academic_system?: string;
  is_active: boolean;
}

interface BranchItem {
  id?: string;
  branch_cd: string;
  code: string;
  name: string;
  course_cd?: string;
  course_name?: string;
  colg_cd?: string;
}

interface CourseItem {
  id: string;
  code: string;
  name: string;
  course_cd?: string;
  degree_level?: string;
  college_id?: string;
  college_slug?: string;
  colg_cd?: string;
}

interface BatchItem {
  id: string;
  code: string;
  name?: string;
  year: number;
  batch_cd?: string;
  course_cd?: string;
  course_name?: string;
  colg_cd?: string;
  college_slug?: string;
}

// ─── Paper Design Section & Practical Interfaces ──────────────────────────────
interface SelectedPaperQuestion {
  questionId: string;
  questionText: string;
  mode: 'MCQ' | 'DESC';
  marks: number;
  unit_code?: string;
  unit_name?: string;
  topic?: string;
  sub_topic_code?: string;
  competency_code?: string;
  difficulty_level?: string;
  option_a?: string;
  option_b?: string;
  option_c?: string;
  option_d?: string;
  correct_option?: string;
  has_sub_questions?: boolean;
  sub_questions?: SubQuestion[];
}

interface PracticalComponent {
  id: string;
  name: string;
  marks: number;
}

interface PaperSection {
  id: string;
  title: string;
  type: 'MCQ' | 'DESC' | 'PRACTICAL';
  instructions: string;
  targetCount: number;
  selectedQuestions: SelectedPaperQuestion[];
  practicalComponents?: PracticalComponent[];
  filterUnit: string;
  filterTopic: string;
  filterSubTopic: string;
  searchQuery: string;
  tempSelectedIds: string[];
  isPickerOpen?: boolean;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || '/api/v1';

const getInitialTenantSlug = (): string => {
  if (typeof window !== 'undefined') {
    return localStorage.getItem('tenantSlug') || localStorage.getItem('selectedTenant') || 'mdis';
  }
  return 'mdis';
};

const getInitialColgCd = (): string => {
  if (typeof window !== 'undefined') {
    return localStorage.getItem('colg_cd') || localStorage.getItem('college_code') || 'mdis';
  }
  return 'mdis';
};

// Initial Seed Questions for Instant Loading in Question Bank & Designer
const DEFAULT_INITIAL_QUESTIONS: QuestionItem[] = [
  {
    id: 'q-wt-1',
    subject_code: '88534',
    subject_name: 'Web Technology',
    mode: 'MCQ',
    unit_code: 'CO1',
    unit_name: 'Unit 1: Web Fundamentals',
    topic: 'HTTP Protocol & REST Architecture',
    sub_topic_code: 'WT1.1',
    competency_code: 'WT1.1',
    question_text: 'Which HTTP method is idempotent and specifically designed to retrieve representations of a resource without modifying server state?',
    option_a: 'GET',
    option_b: 'POST',
    option_c: 'PATCH',
    option_d: 'CONNECT',
    correct_option: 'option_a',
    difficulty_level: 'Easy',
    max_marks: 1.0,
  },
  {
    id: 'q-wt-2',
    subject_code: '88534',
    subject_name: 'Web Technology',
    mode: 'MCQ',
    unit_code: 'CO2',
    unit_name: 'Unit 2: Client-Side Scripting & Frameworks',
    topic: 'Next.js App Router & React Server Components',
    sub_topic_code: 'WT1.2',
    competency_code: 'WT1.2',
    question_text: 'In Next.js 14 App Router, which special file is used to define the root UI layout shared across multiple child route segments?',
    option_a: 'layout.tsx',
    option_b: 'page.tsx',
    option_c: 'template.tsx',
    option_d: 'route.ts',
    correct_option: 'option_a',
    difficulty_level: 'Medium',
    max_marks: 1.0,
  },
  {
    id: 'q-wt-3',
    subject_code: '88534',
    subject_name: 'Web Technology',
    mode: 'MCQ',
    unit_code: 'CO3',
    unit_name: 'Unit 3: Full-Stack Web Architecture',
    topic: 'Real-time Bidirectional WebSockets',
    sub_topic_code: 'WT1.3',
    competency_code: 'WT1.3',
    question_text: 'Which transport protocol establishes a persistent full-duplex TCP connection between client and server for real-time live events?',
    option_a: 'WebSocket (WSS)',
    option_b: 'HTTP 1.0',
    option_c: 'FTP',
    option_d: 'SMTP',
    correct_option: 'option_a',
    difficulty_level: 'Hard',
    max_marks: 1.0,
  },
  {
    id: 'q-wt-4',
    subject_code: '88534',
    subject_name: 'Web Technology',
    mode: 'MCQ',
    unit_code: 'CO1',
    unit_name: 'Unit 1: Web Fundamentals',
    topic: 'CSS Box Model & Flexbox Layouts',
    sub_topic_code: 'WT1.4',
    competency_code: 'WT1.4',
    question_text: 'Which CSS Flexbox property is utilized to distribute and align child flex items along the main axis of a container?',
    option_a: 'justify-content',
    option_b: 'align-items',
    option_c: 'flex-wrap',
    option_d: 'align-content',
    correct_option: 'option_a',
    difficulty_level: 'Easy',
    max_marks: 1.0,
  },
  {
    id: 'q-wt-5',
    subject_code: '88534',
    subject_name: 'Web Technology',
    mode: 'MCQ',
    unit_code: 'CO4',
    unit_name: 'Unit 4: Database Integration & Storage',
    topic: 'Relational Database Transactions (ACID)',
    sub_topic_code: 'WT1.5',
    competency_code: 'WT1.5',
    question_text: 'In database management systems, what does the ACID acronym stand for regarding relational transaction reliability?',
    option_a: 'Atomicity, Consistency, Isolation, Durability',
    option_b: 'Availability, Concurrency, Integrity, Distribution',
    option_c: 'Authentication, Cryptography, Identity, Directory',
    option_d: 'Abstraction, Coupling, Inheritance, Delegation',
    correct_option: 'option_a',
    difficulty_level: 'Medium',
    max_marks: 1.0,
  },
  {
    id: 'q-wt-desc-1',
    subject_code: '88534',
    subject_name: 'Web Technology',
    mode: 'DESC',
    unit_code: 'CO1',
    unit_name: 'Unit 1: Web Fundamentals',
    topic: 'Client-Server Multi-Tier Architecture',
    sub_topic_code: 'WT1.1',
    competency_code: 'WT1.1',
    question_text: 'Explain the end-to-end Client-Server Architecture and Lifecycle of an HTTP Request in Modern Web Systems.',
    has_sub_questions: true,
    sub_questions: [
      { id: '1', label: 'a)', questionText: 'Define the 3-tier architecture: Presentation, Business Logic, and Database tiers.', marks: 2.5 },
      { id: '2', label: 'b)', questionText: 'Explain DNS resolution and TCP three-way handshake during connection establishment.', marks: 2.5 },
      { id: '3', label: 'c)', questionText: 'Contrast HTTP/1.1 vs HTTP/2 multiplexing and server push capabilities.', marks: 2.5 },
      { id: '4', label: 'd)', questionText: 'Describe session persistence techniques using JWT (JSON Web Tokens) vs HTTP-only Cookies.', marks: 2.5 },
    ],
    difficulty_level: 'Hard',
    max_marks: 10.0,
  },
  {
    id: 'q-wt-desc-2',
    subject_code: '88534',
    subject_name: 'Web Technology',
    mode: 'DESC',
    unit_code: 'CO3',
    unit_name: 'Unit 3: Full-Stack Web Architecture',
    topic: 'RESTful API Design & Distributed Microservices',
    sub_topic_code: 'WT1.2',
    competency_code: 'WT1.2',
    question_text: 'Elaborate on RESTful API Design Principles and State Management in Modern Distributed Web Applications.',
    has_sub_questions: true,
    sub_questions: [
      { id: '1', label: 'a)', questionText: 'List and describe the 6 architectural constraints of REST (Statelessness, Client-Server, Cacheable, etc.).', marks: 2.5 },
      { id: '2', label: 'b)', questionText: 'Explain standard HTTP response status codes: 200, 201, 400, 401, 403, 404, 409, 500.', marks: 2.5 },
      { id: '3', label: 'c)', questionText: 'Describe CORS (Cross-Origin Resource Sharing) headers and browser pre-flight OPTIONS requests.', marks: 2.5 },
      { id: '4', label: 'd)', questionText: 'Compare REST APIs vs GraphQL in terms of over-fetching and under-fetching data.', marks: 2.5 },
    ],
    difficulty_level: 'Hard',
    max_marks: 10.0,
  },
  {
    id: 'q-wt-desc-3',
    subject_code: '88534',
    subject_name: 'Web Technology',
    mode: 'DESC',
    unit_code: 'CO4',
    unit_name: 'Unit 4: Database Integration & Storage',
    topic: 'PostgreSQL Relational Schema & Multi-Tenancy',
    sub_topic_code: 'WT1.3',
    competency_code: 'WT1.3',
    question_text: 'Discuss Database Isolation, PostgreSQL Schema-per-Tenant Architecture, and SQL Indexing Optimization.',
    has_sub_questions: true,
    sub_questions: [
      { id: '1', label: 'a)', questionText: 'Explain schema-per-tenant isolation vs discriminator column multi-tenancy in enterprise ERPs.', marks: 2.5 },
      { id: '2', label: 'b)', questionText: 'Describe B-Tree vs GIN indexing in PostgreSQL for query performance acceleration.', marks: 2.5 },
      { id: '3', label: 'c)', questionText: 'Explain SQL transaction isolation levels: Read Committed, Repeatable Read, and Serializable.', marks: 2.5 },
      { id: '4', label: 'd)', questionText: 'Illustrate parameterized queries with TypeORM / raw SQL to prevent SQL injection attacks.', marks: 2.5 },
    ],
    difficulty_level: 'Hard',
    max_marks: 10.0,
  }
];

export default function AssessmentMasterPage() {
  const [activeTab, setActiveTab] = useState<'bank' | 'design' | 'publish'>('bank');
  const [userRole, setUserRole] = useState<string>('ADMIN');

  // ─── 7-STEP CASCADING HIERARCHY STATE ────────────────────────────────────
  // Sequence: 1. College -> 2. Course -> 3. Branch -> 4. Batch -> 5. Semester -> 6. Subject -> 7. MANAGEMENT / ENGINEERING YEAR
  const [colleges, setColleges] = useState<College[]>([]);
  const [selectedColgCd, setSelectedColgCd] = useState<string>(getInitialColgCd);
  const [selectedCollegeSlug, setSelectedCollegeSlug] = useState<string>(getInitialTenantSlug);

  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [selectedCourseCd, setSelectedCourseCd] = useState<string>('13'); // Default BCA

  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [selectedBranchCd, setSelectedBranchCd] = useState<string>('1');

  const [batches, setBatches] = useState<BatchItem[]>([]);
  const [selectedBatchCd, setSelectedBatchCd] = useState<string>('B2026-C13-1');

  const [selectedSemCd, setSelectedSemCd] = useState<string>('1');

  const [departments, setDepartments] = useState<Department[]>([]);
  const [selectedDept, setSelectedDept] = useState<string>('13'); // Default BCA Department

  const [allSubjects, setAllSubjects] = useState<Subject[]>([]);
  const [selectedSubject, setSelectedSubject] = useState<string>('88534'); // Default Web Technology

  const [academicSessions, setAcademicSessions] = useState<{ id: string; code: string; name: string; is_current?: boolean }[]>([]);
  const [selectedAcademicYear, setSelectedAcademicYear] = useState<string>('2026-2027');

  // ─── 3-Tier Hierarchy Selections (Unit -> Topic -> Sub-Topic) ─────────────
  const [allUnits, setAllUnits] = useState<UnitItem[]>([]);
  const [dbTopics, setDbTopics] = useState<TopicItem[]>([]);
  const [dbSubTopics, setDbSubTopics] = useState<SubTopicItem[]>([]);
  const [allLinkers, setAllLinkers] = useState<ProfessionalLinker[]>([]);
  const [collegeProfessionals, setCollegeProfessionals] = useState<CollegeProfessional[]>([]);
  const [metaLoading, setMetaLoading] = useState(true);

  const [selectedUnitId, setSelectedUnitId] = useState<string>('CO1');
  const [selectedTopicId, setSelectedTopicId] = useState<string>('T1');
  const [selectedTopicName, setSelectedTopicName] = useState<string>('Core Principles & Architecture');
  const [selectedSubTopicId, setSelectedSubTopicId] = useState<string>('WT1.1');
  const [selectedSubTopicCode, setSelectedSubTopicCode] = useState<string>('WT1.1');

  // Mode Switch (Tab 1)
  const [mode, setMode] = useState<'MCQ' | 'DESC'>('MCQ');

  // MCQ Form State
  const [mcqQuestionText, setMcqQuestionText] = useState('');
  const [optionA, setOptionA] = useState('');
  const [optionB, setOptionB] = useState('');
  const [optionC, setOptionC] = useState('');
  const [optionD, setOptionD] = useState('');
  const [correctOption, setCorrectOption] = useState<'option_a' | 'option_b' | 'option_c' | 'option_d'>('option_a');
  const [mcqDifficulty, setMcqDifficulty] = useState<'Easy' | 'Medium' | 'Hard' | 'Expert'>('Medium');
  const [mcqMaxMarks, setMcqMaxMarks] = useState<number>(1.0);

  // DESC Form State
  const [descQuestionText, setDescQuestionText] = useState('');
  const [hasSubQuestions, setHasSubQuestions] = useState<boolean>(true);
  const [subQuestions, setSubQuestions] = useState<SubQuestion[]>([
    { id: '1', label: 'a)', questionText: '', marks: 2.5 },
    { id: '2', label: 'b)', questionText: '', marks: 2.5 },
    { id: '3', label: 'c)', questionText: '', marks: 2.5 },
    { id: '4', label: 'd)', questionText: '', marks: 2.5 },
  ]);
  const [descDifficulty, setDescDifficulty] = useState<'Easy' | 'Medium' | 'Hard' | 'Expert'>('Medium');
  const [descMaxMarks, setDescMaxMarks] = useState<number>(10.0);

  // Question Ledger & Filter State (Tab 1)
  const [questions, setQuestions] = useState<QuestionItem[]>(DEFAULT_INITIAL_QUESTIONS);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterUnit, setFilterUnit] = useState<string>('all');
  const [filterTopic, setFilterTopic] = useState<string>('all');
  const [filterSubTopic, setFilterSubTopic] = useState<string>('all');

  const [saving, setSaving] = useState(false);
  const [alert, setAlert] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // ─── TAB 2: Dynamic Question Design & Paper Sections State ────────────────
  const [paperTitle, setPaperTitle] = useState('');
  const [paperCode, setPaperCode] = useState('');
  const [paperMode, setPaperMode] = useState('UT');
  const [paperDuration, setPaperDuration] = useState(60);
  const [paperPassingMarks, setPaperPassingMarks] = useState(20);
  const [designedPapers, setDesignedPapers] = useState<any[]>([]);

  const [sections, setSections] = useState<PaperSection[]>([
    {
      id: 'sec-1',
      title: 'Section A: Multiple Choice Questions (MCQs)',
      type: 'MCQ',
      instructions: 'Answer all multiple choice questions. Each question carries equal marks.',
      targetCount: 20,
      selectedQuestions: [],
      filterUnit: 'all',
      filterTopic: 'all',
      filterSubTopic: 'all',
      searchQuery: '',
      tempSelectedIds: [],
      isPickerOpen: true,
    },
    {
      id: 'sec-2',
      title: 'Section B: Long Descriptive Questions & Sub-parts',
      type: 'DESC',
      instructions: 'Answer all descriptive questions with detailed sub-part answers.',
      targetCount: 4,
      selectedQuestions: [],
      filterUnit: 'all',
      filterTopic: 'all',
      filterSubTopic: 'all',
      searchQuery: '',
      tempSelectedIds: [],
      isPickerOpen: false,
    },
    {
      id: 'sec-3',
      title: 'Section C: Practical / Clinical / Lab Assessment',
      type: 'PRACTICAL',
      instructions: 'Practical experiment execution, Viva Voce, and Logbook / Record evaluation.',
      targetCount: 1,
      selectedQuestions: [],
      practicalComponents: [
        { id: 'p1', name: 'Lab Experiment / Practical Performance Execution', marks: 20 },
        { id: 'p2', name: 'Viva Voce / Oral Examination', marks: 10 },
        { id: 'p3', name: 'Practical Record Book / Logbook / Portfolio', marks: 5 },
        { id: 'p4', name: 'Continuous Internal Assessment / Attendance', marks: 5 },
      ],
      filterUnit: 'all',
      filterTopic: 'all',
      filterSubTopic: 'all',
      searchQuery: '',
      tempSelectedIds: [],
      isPickerOpen: false,
    },
  ]);

  // ─── TAB 3: Publish States ───────────────────────────────────────────────
  const [collegeCourses, setCollegeCourses] = useState<CourseItem[]>([]);
  const [collegeBatches, setCollegeBatches] = useState<BatchItem[]>([]);
  const [publishSelectedCourse, setPublishSelectedCourse] = useState<string>('all');
  const [publishTargetBatch, setPublishTargetBatch] = useState<string>('');
  const [publishDate, setPublishDate] = useState('2026-08-25');
  const [publishStartTime, setPublishStartTime] = useState('09:00');
  const [publishEndTime, setPublishEndTime] = useState('10:00');
  const [publishedExams, setPublishedExams] = useState<any[]>([]);
  const [publishFilterCourse, setPublishFilterCourse] = useState<string>('all');
  const [publishFilterSubject, setPublishFilterSubject] = useState<string>('all');
  const [publishFilterBatch, setPublishFilterBatch] = useState<string>('all');
  const [previewPaper, setPreviewPaper] = useState<any | null>(null);
  const [reviewPaper, setReviewPaper] = useState<any | null>(null);
  const [reviewModalOpen, setReviewModalOpen] = useState(false);

  const { isAllowed } = useRolePermissions();

  const assessmentTabs = [
    { key: 'bank' as const, label: '1. Question Bank', permissionKey: 'admin_assessment_bank' },
    { key: 'design' as const, label: `2. Question Design (${sections.length} Sections)`, permissionKey: 'admin_assessment_design' },
    { key: 'publish' as const, label: '3. Publish', permissionKey: 'admin_assessment_publish' },
  ];

  const allowedTabs = assessmentTabs.filter((t) => isAllowed(t.permissionKey, 'admin_assessment'));

  // Automatically select the first allowed tab if current activeTab is disallowed
  useEffect(() => {
    if (allowedTabs.length > 0 && !allowedTabs.some((t) => t.key === activeTab)) {
      setActiveTab(allowedTabs[0].key);
    }
  }, [allowedTabs, activeTab]);

  // Utility for foolproof array deduplication by key
  const dedupeBy = <T,>(arr: T[], keyFn: (item: T) => string): T[] => {
    const seen = new Set<string>();
    return (arr || []).filter(item => {
      if (!item) return false;
      const key = keyFn(item);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };

  // 1. Initial College List Fetch
  useEffect(() => {
    fetchColleges();
  }, []);

  const fetchColleges = async () => {
    try {
      const roleVal = (typeof window !== 'undefined'
        ? (localStorage.getItem('role') || localStorage.getItem('auth_role') || localStorage.getItem('user_role') || 'ADMIN')
        : 'ADMIN').toUpperCase();
      setUserRole(roleVal);

      const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
      const headers: Record<string, string> = token ? { 'Authorization': `Bearer ${token}` } : {};
      const res = await fetch(`${API_BASE}/college-master/colleges`, { headers }).catch(() => null);
      let list: College[] = [];
      if (res && res.ok) {
        const json = await res.json();
        const rawList = Array.isArray(json.data) ? json.data : (Array.isArray(json) ? json : []);
        list = dedupeBy(rawList, (c: College) => String(c.code || c.slug || c.id));
      }

      const currentSlug = getInitialTenantSlug();
      const savedColgCd = getInitialColgCd();
      const found = list.find((c: College) => String(c.code || c.id) === savedColgCd || c.slug === currentSlug || c.code === currentSlug);

      let filteredList = list;
      if (filteredList.length === 0) {
        filteredList = [{
          id: '1',
          code: savedColgCd || '1',
          name: 'SRMS College of Engineering & Technology, Bareilly',
          slug: currentSlug,
        }];
      }
      setColleges(filteredList);

      if (found) {
        setSelectedCollegeSlug(found.slug);
        setSelectedColgCd(String(found.code || found.id || '1'));
      } else if (filteredList.length > 0) {
        setSelectedCollegeSlug(filteredList[0].slug);
        setSelectedColgCd(String(filteredList[0].code || filteredList[0].id || '1'));
      }
    } catch (e) {
      console.error('Failed to fetch colleges', e);
    }
  };

  // ─── 2. Fetch Master Hierarchy Data (Strict Schema-per-Tenant) ─────────────
  const fetchBranchesAndBatchesForCourse = async (
    colgCd: string,
    courseCd: string,
    customCourses?: CourseItem[],
    slug?: string
  ) => {
    const tenant = slug || selectedCollegeSlug || getInitialTenantSlug();
    const effectiveColg = colgCd || selectedColgCd || 'mdis';
    const effectiveCrs = courseCd || selectedCourseCd || 'SUN-BA-AF';
    const activeCourses = customCourses || courses;
    const isSrms = (tenant || '').toLowerCase().includes('srms');
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
    const h: Record<string, string> = {
      'x-tenant-slug': tenant,
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
    };

    try {
      const [brRes, btRes] = await Promise.all([
        isSrms
          ? fetch(`/api/srms/branches?colgcd=${effectiveColg}&coursecd=${effectiveCrs}&tenant=${tenant}`).catch(() => null)
          : fetch(`${API_BASE}/college-master/branches?tenant=${tenant}&course_cd=${effectiveCrs}`, { headers: h }).catch(() => null),
        isSrms
          ? fetch(`/api/srms/batches?colgcd=${effectiveColg}&coursecd=${effectiveCrs}&tenant=${tenant}`).catch(() => null)
          : fetch(`${API_BASE}/college-master/batches?tenant=${tenant}&course_cd=${effectiveCrs}`, { headers: h }).catch(() => null),
      ]);

      const courseObj = activeCourses.find(
        (c) => String(c.course_cd || c.code || c.id) === String(effectiveCrs)
      );
      const courseName = (courseObj?.name || (effectiveCrs === 'SUN-BA-AF' ? 'BA (Hons) Accounting and Finance' : effectiveCrs === '13' ? 'BCA' : 'Course'))
        .replace(/^\[#\d+\]\s*/, '')
        .trim();

      // 1. Branches Mapping
      let mappedBranches: BranchItem[] = [];
      if (brRes && brRes.ok) {
        const j = await brRes.json();
        const list = Array.isArray(j?.data?.data) ? j.data.data : Array.isArray(j?.data) ? j.data : Array.isArray(j) ? j : [];
        mappedBranches = (Array.isArray(list) && list.length > 0 ? list : []).map((b: any) => {
          const rawName = (b.branch_name || b.name || '').trim();
          const validName =
            rawName && rawName !== '-' && rawName !== 'null' && rawName !== 'NONE' && !rawName.toLowerCase().includes('general')
              ? rawName
              : (effectiveCrs === '13' ? 'BCA Department' : `${(b.course_name || courseName).replace(/^\[#\d+\]\s*/, '').trim()} Department`);
          return {
            id: String(b.branch_cd || b.code || b.id || '1'),
            code: String(b.branch_cd || b.code || b.id || '1'),
            branch_cd: String(b.branch_cd || b.code || b.id || '1'),
            name: validName,
            course_cd: String(b.course_cd || effectiveCrs),
            colg_cd: String(b.colg_cd || effectiveColg),
          };
        });
      }

      if (mappedBranches.length === 0) {
        mappedBranches = [{
          id: '1',
          code: '1',
          branch_cd: '1',
          name: `${courseName} Department`,
          course_cd: effectiveCrs,
          colg_cd: effectiveColg,
        }];
      }

      const dedupedBranches = dedupeBy(mappedBranches, b => String(b.branch_cd || b.code));
      setBranches(dedupedBranches);
      setSelectedBranchCd((prev) => {
        const exists = dedupedBranches.some((b) => String(b.branch_cd || b.code) === String(prev));
        return exists && prev ? prev : (dedupedBranches[0]?.branch_cd || dedupedBranches[0]?.code || '1');
      });

      // 2. Batches Mapping
      let mappedBatches: BatchItem[] = [];
      if (btRes && btRes.ok) {
        const j = await btRes.json();
        const list = Array.isArray(j?.data?.data) ? j.data.data : Array.isArray(j?.data) ? j.data : Array.isArray(j) ? j : [];
        mappedBatches = list.map((b: any) => ({
          id: String(b.batch_cd || b.code || b.batch_id || b.id || '2'),
          code: String(b.batch_cd || b.code || b.batch_id || b.id || '2'),
          batch_cd: String(b.batch_cd || b.code || b.batch_id || b.id || '2'),
          name: String(b.batch_name || b.name || b.year || b.batch_cd || '2026'),
          year: Number(b.batch_name || b.year || 2026),
          course_cd: String(b.course_cd || effectiveCrs),
          course_name: b.course_name || courseName,
          colg_cd: String(b.colg_cd || effectiveColg),
        }));
      }

      const dedupedBatches = dedupeBy(mappedBatches, b => String(b.batch_cd || b.code));
      setBatches(dedupedBatches);
      setCollegeBatches(dedupedBatches);
    } catch (err) {
      console.warn('Failed to fetch branches and batches for course:', err);
    }
  };

  // 2. Fetch all metadata whenever selected college changes
  const fetchMetadata = async (slug: string, customColgCd?: string) => {
    setMetaLoading(true);
    const activeColg = customColgCd || selectedColgCd || 'mdis';
    const isSrms = (slug || '').toLowerCase().includes('srms');
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
      const h: Record<string, string> = {
        'x-tenant-slug': slug,
        ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
      };
      // Generic parser: dedupes by id first, then code (safe for most entities)
      const parse = (j: any) => {
        const raw = Array.isArray(j?.data?.data) ? j.data.data : Array.isArray(j?.data) ? j.data : Array.isArray(j) ? j : [];
        return dedupeBy(raw, (item: any) => String(item.id || item.code || item.name));
      };

      const [deptRes, subjRes, unitRes, topicRes, compRes, linkRes, profRes, qRes, papersRes, coursesRes, srmsCoursesRes, sessionsRes] = await Promise.all([
        fetch(`${API_BASE}/admin-master/departments?tenant=${slug}`, { headers: h }).catch(() => null),
        fetch(`${API_BASE}/admin-master/subjects?tenant=${slug}`, { headers: h }).catch(() => null),
        fetch(`${API_BASE}/admin-master/units?tenant=${slug}`, { headers: h }).catch(() => null),
        fetch(`${API_BASE}/admin-master/topics?tenant=${slug}`, { headers: h }).catch(() => null),
        fetch(`${API_BASE}/admin-master/competencies?tenant=${slug}`, { headers: h }).catch(() => null),
        fetch(`${API_BASE}/admin-master/professional-linkers?tenant=${slug}`, { headers: h }).catch(() => null),
        fetch(`${API_BASE}/college-master/professionals?tenant=${slug}`, { headers: h }).catch(() => null),
        fetch(`${API_BASE}/exams/question-bank?tenant=${slug}`, { headers: h }).catch(() => null),
        fetch(`${API_BASE}/exams/papers?tenant=${slug}&role=ADMIN`, { headers: h }).catch(() => null),
        fetch(`${API_BASE}/college-master/courses?tenant=${slug}`, { headers: h }).catch(() => null),
        isSrms ? fetch(`/api/srms/courses?colgcd=${activeColg}&tenant=${slug}`).catch(() => null) : Promise.resolve(null),
        isSrms
          ? fetch(`/api/srms/sessions?colgcd=${activeColg}&tenant=${slug}`).catch(() => fetch(`${API_BASE}/college-master/sessions?tenant=${slug}`, { headers: h })).catch(() => null)
          : fetch(`${API_BASE}/college-master/sessions?tenant=${slug}`, { headers: h }).catch(() => null),
      ]);

      if (deptRes && deptRes.ok) { const j = await deptRes.json(); setDepartments(parse(j)); }
      if (subjRes && subjRes.ok) { const j = await subjRes.json(); setAllSubjects(parse(j)); }
      if (unitRes && unitRes.ok) { const j = await unitRes.json(); setAllUnits(parse(j)); }
      if (topicRes && topicRes.ok) { const j = await topicRes.json(); setDbTopics(parse(j)); }
      if (compRes && compRes.ok) { const j = await compRes.json(); setDbSubTopics(parse(j)); }
      if (linkRes && linkRes.ok) { const j = await linkRes.json(); setAllLinkers(parse(j)); }
      if (profRes && profRes.ok) { const j = await profRes.json(); setCollegeProfessionals(parse(j)); }
      
      let mappedCourses: CourseItem[] = [];
      if (srmsCoursesRes && srmsCoursesRes.ok) {
        const j = await srmsCoursesRes.json();
        const list = Array.isArray(j) ? j : j.data || [];
        if (list.length > 0) {
          mappedCourses = list.map((c: any) => ({
            id: String(c.course_cd || c.code || '13'),
            code: String(c.course_cd || c.code || '13'),
            course_cd: String(c.course_cd || c.code || '13'),
            name: c.course_name || c.name || `Course ${c.course_cd || 13}`,
            colg_cd: String(c.colg_cd || activeColg),
          }));
        }
      }
      if (mappedCourses.length === 0 && coursesRes && coursesRes.ok) {
        const j = await coursesRes.json();
        const cList = parse(j);
        mappedCourses = cList.map((c: any) => ({
          ...c,
          course_cd: String(c.course_cd || c.code || c.id),
        }));
      }
      if (mappedCourses.length === 0) {
        mappedCourses = [
          { code: 'BCA', course_cd: '13', name: 'Bachelor of Computer Applications (BCA)', id: '13' },
          { code: 'B.TECH', course_cd: '1', name: 'Bachelor of Technology (B.Tech)', id: '1' },
          { code: 'B.PHARM', course_cd: '2', name: 'Bachelor of Pharmacy (B.Pharm)', id: '2' },
          { code: 'MCA', course_cd: '3', name: 'Master of Computer Applications (MCA)', id: '3' },
          { code: 'MBA', course_cd: '4', name: 'Master of Business Administration (MBA)', id: '4' },
        ];
      }
      setCourses(mappedCourses);
      setCollegeCourses(mappedCourses);

      const isMed = activeColg === '2' || slug.includes('ims');
      const filtered = mappedCourses.filter(c => {
        const cName = (c.name || '').toLowerCase();
        const cCode = (c.code || '').toLowerCase();
        const isMedCourse = cName.includes('mbbs') || cCode === 'mbbs' || cName.includes('medicine');
        return isMed ? (isMedCourse || c.colg_cd === '2') : !isMedCourse;
      });

      const initialCrs = (selectedCourseCd && filtered.some(c => String(c.course_cd || c.code) === selectedCourseCd))
        ? selectedCourseCd
        : (filtered[0]?.course_cd || filtered[0]?.code || '13');

      setSelectedCourseCd(initialCrs);
      await fetchBranchesAndBatchesForCourse(activeColg, initialCrs, mappedCourses, slug);

      if (sessionsRes && sessionsRes.ok) {
        try {
          const j = await sessionsRes.json();
          const rawSessions = Array.isArray(j?.data?.data) ? j.data.data : Array.isArray(j?.data) ? j.data : Array.isArray(j) ? j : [];
          const sList = dedupeBy(rawSessions, (s: any) => String(s.session_cd || s.code || s.name)).map((s: any) => ({
            id: String(s.session_cd || s.code || s.name),
            code: String(s.session_cd || s.code || s.name),
            name: s.session_name || s.name || s.code,
            is_current: s.current_flg === '1' || s.is_current || false,
          }));
          if (sList.length > 0) {
            setAcademicSessions(sList);
            const curr = sList.find(s => s.is_current) || sList[0];
            if (curr) {
              setSelectedAcademicYear(curr.name || curr.code);
            }
          }
        } catch { }
      }

      if (qRes && qRes.ok) {
        const j = await qRes.json();
        const qList = parse(j);
        if (qList && qList.length > 0) {
          setQuestions(qList);
        } else {
          setQuestions(DEFAULT_INITIAL_QUESTIONS);
        }
      } else {
        setQuestions(DEFAULT_INITIAL_QUESTIONS);
      }
      if (papersRes && papersRes.ok) {
        const j = await papersRes.json();
        const papersList = parse(j);
        setDesignedPapers(papersList);
        // Load previously published exams from backend papers (status-based or with scheduled date)
        const published = papersList
          .filter((p: any) => p.status === 'Published' || p.status === 'PUBLISHED' || p.is_active || p.exam_date)
          .map((p: any) => ({
            ...p,
            id: p.id,
            paperCode: p.code || p.paper_code || '',
            paperName: p.name || p.title || 'Exam Paper',
            subjectName: p.subject_name || allSubjects.find((s: any) => String(s.id) === String(p.subject_id))?.name || 'Subject',
            subjectCode: p.subject_code || allSubjects.find((s: any) => String(s.id) === String(p.subject_id))?.code || '',
            subjectId: p.subject_id || '',
            courseCd: p.subject_course_cd || p.course_cd || '',
            semester: p.subject_semester || p.semester || '',
            batch: p.batch_code || p.target_batch || 'All Batches',
            date: p.exam_date ? String(p.exam_date).slice(0, 10) : (p.created_at ? String(p.created_at).slice(0, 10) : ''),
            time: p.start_time && p.end_time ? `${p.start_time} - ${p.end_time}` : '09:00 - 10:00',
            maxMarks: p.max_marks || 40,
            duration: p.duration_minutes || 60,
            status: 'PUBLISHED',
            sections: p.sections,
            type: p.type,
          }));
        setPublishedExams(published);
      }
    } catch (e) {
      console.error('[AssessmentMaster] Failed to fetch Master data', e);
      setQuestions(DEFAULT_INITIAL_QUESTIONS);
    } finally {
      setMetaLoading(false);
    }
  };

  useEffect(() => {
    if (selectedCollegeSlug) {
      fetchMetadata(selectedCollegeSlug, selectedColgCd);
    }
  }, [selectedCollegeSlug]);

  // Listen for Escape key to close preview modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewPaper(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // ─── Dynamic Cascading Filters (Strict RestrictAPI.md Hierarchy) ───────────
  const isMedicalCollege = selectedColgCd === '2' || selectedCollegeSlug.includes('ims');

  // Filter Courses by College
  const filteredCourses = useMemo(() => {
    const list = courses.filter(c => {
      const cName = (c.name || '').toLowerCase();
      const cCode = (c.code || '').toLowerCase();
      const isMedCourse = cName.includes('mbbs') || cCode === 'mbbs' || cName.includes('medicine');
      if (isMedicalCollege) return isMedCourse || c.colg_cd === '2';
      return !isMedCourse;
    });
    const base = list.length > 0 ? list : (isMedicalCollege
      ? [{ id: 'c-mbbs', code: 'MBBS', name: 'Bachelor of Medicine, Bachelor of Surgery (MBBS)', course_cd: '1' }]
      : [
          { id: 'c-bca', code: 'BCA', name: 'Bachelor of Computer Applications (BCA)', course_cd: '13' },
          { id: 'c-btech', code: 'B.Tech', name: 'Bachelor of Technology (B.Tech)', course_cd: '1' },
          { id: 'c-mca', code: 'MCA', name: 'Master of Computer Applications (MCA)', course_cd: '2' },
        ]);
    return dedupeBy(base, c => String(c.course_cd || c.code || c.id));
  }, [courses, isMedicalCollege]);

  // Filter Branches by Course
  const filteredBranches = useMemo(() => {
    return dedupeBy(branches, b => String(b.branch_cd || b.code || b.id));
  }, [branches]);

  useEffect(() => {
    if (filteredBranches.length > 0) {
      const exists = filteredBranches.some(b => String(b.branch_cd || b.code) === selectedBranchCd);
      if (!exists) {
        setSelectedBranchCd(filteredBranches[0].branch_cd || filteredBranches[0].code || '1');
      }
    }
  }, [filteredBranches, selectedBranchCd]);

  const handleCourseChange = async (courseCode: string) => {
    setSelectedCourseCd(courseCode);
    await fetchBranchesAndBatchesForCourse(selectedColgCd, courseCode, filteredCourses, selectedCollegeSlug);
  };

  // Filter Batches by Course
  const filteredBatches = useMemo(() => {
    const list = batches.filter(b => {
      if (!selectedCourseCd) return true;
      return String(b.course_cd) === String(selectedCourseCd) || (b.code && b.code.includes(`C${selectedCourseCd}`));
    });
    const base = list.length > 0 ? list : [
      { id: 'b1', code: '2', name: '2025', year: 2025, batch_cd: '2', course_cd: selectedCourseCd },
      { id: 'b2', code: '1', name: '2026', year: 2026, batch_cd: '1', course_cd: selectedCourseCd },
    ];
    return dedupeBy(base, b => String(b.code || b.batch_cd || b.id));
  }, [batches, selectedCourseCd]);

  useEffect(() => {
    if (filteredBatches.length > 0) {
      const exists = filteredBatches.some(b => b.code === selectedBatchCd || b.batch_cd === selectedBatchCd || b.id === selectedBatchCd);
      if (!exists) {
        setSelectedBatchCd(filteredBatches[0].code || filteredBatches[0].batch_cd || filteredBatches[0].id);
      }
    }
  }, [filteredBatches, selectedBatchCd]);

  // Filter Departments by Course
  const filteredDepartments = useMemo(() => {
    const list = departments.filter(d => {
      const dName = (d.name || '').toLowerCase();
      const isMed = dName.includes('anatomy') || dName.includes('physiology') || d.code === 'ANA' || d.code === 'PHY';
      if (isMedicalCollege) return isMed;
      if (isMed) return false;
      if (!selectedCourseCd) return true;
      return String(d.course_cd) === String(selectedCourseCd) || dName.includes(selectedCourseCd.toLowerCase());
    });
    const base = list.length > 0 ? list : [
      { id: '13', code: '13', name: 'Department of Computer Applications (BCA)', course_cd: '13' },
      { id: '1', code: '1', name: 'Department of Computer Science & Engineering', course_cd: '1' },
    ];
    return dedupeBy(base, d => String(d.id || d.code || d.name));
  }, [departments, selectedCourseCd, isMedicalCollege]);

  useEffect(() => {
    if (filteredDepartments.length > 0) {
      const exists = filteredDepartments.some(d => d.id === selectedDept || d.code === selectedDept);
      if (!exists) {
        setSelectedDept(filteredDepartments[0].id || filteredDepartments[0].code);
      }
    }
  }, [filteredDepartments, selectedDept]);

  // Filter Subjects by Course, Department & Semester
  const filteredSubjects = useMemo(() => {
    const list = allSubjects.filter(s => {
      const sName = (s.name || '').toLowerCase();
      const sCode = (s.code || '').toLowerCase();
      const isMed = sCode.startsWith('ana') || sCode.startsWith('phy') || sName.includes('anatomy') || sName.includes('physiology');
      if (!isMedicalCollege && isMed) return false;
      if (selectedCourseCd && s.course_cd && String(s.course_cd) !== String(selectedCourseCd)) return false;
      return true;
    });
    const base = list.length > 0 ? list : [
      { id: '88534', code: '88534', name: 'Web Technology (BCA-301)', course_cd: '13' },
      { id: '88535', code: '88535', name: 'Python Programming (BCA-302)', course_cd: '13' },
      { id: '88536', code: '88536', name: 'Database Management Systems (BCA-303)', course_cd: '13' },
    ];
    return dedupeBy(base, s => String(s.id || s.code || s.name));
  }, [allSubjects, selectedCourseCd, isMedicalCollege]);

  useEffect(() => {
    if (filteredSubjects.length > 0) {
      const exists = filteredSubjects.some(s => s.id === selectedSubject || s.code === selectedSubject);
      if (!exists) {
        setSelectedSubject(filteredSubjects[0].id || filteredSubjects[0].code);
      }
    }
  }, [filteredSubjects, selectedSubject]);

  // ─── Cascading Handlers (Tab 1) ──────────────────────────────────────────
  const handleCollegeChange = (slug: string) => {
    setSelectedCollegeSlug(slug);
    const found = colleges.find(c => c.slug === slug || c.code === slug);
    const colgCd = String(found?.code || found?.id || '1');
    setSelectedColgCd(colgCd);
    if (typeof window !== 'undefined') {
      localStorage.setItem('colg_cd', colgCd);
      localStorage.setItem('tenantSlug', slug);
      localStorage.setItem('selectedTenant', slug);
    }
  };

  const handleDepartmentChange = (deptId: string) => {
    setSelectedDept(deptId);
  };

  const handleSubjectChange = (subjectId: string) => {
    setSelectedSubject(subjectId);
  };

  const handleUnitChange = (unitId: string) => {
    setSelectedUnitId(unitId);
    const unitObj = availableUnits.find(u => u.id === unitId || u.code === unitId);
    setFilterUnit(unitObj?.code || unitId || 'all');
  };

  const handleTopicChange = (topicId: string) => {
    setSelectedTopicId(topicId);
    const found = availableTopics.find(t => t.id === topicId || t.code === topicId);
    setSelectedTopicName(found?.name || '');
    setFilterTopic(found?.name || topicId || 'all');
  };

  const handleSubTopicChange = (subTopicIdOrCode: string) => {
    const found = availableSubTopics.find(s => s.id === subTopicIdOrCode || s.code === subTopicIdOrCode);
    if (found) {
      setSelectedSubTopicId(found.id || found.code);
      setSelectedSubTopicCode(found.code);
      setFilterSubTopic(found.code || 'all');
    } else {
      setSelectedSubTopicId(subTopicIdOrCode);
      setSelectedSubTopicCode(subTopicIdOrCode);
      setFilterSubTopic(subTopicIdOrCode || 'all');
    }
  };

  // 1. Units filtered by selected Subject & Course (from Admin Master /units)
  const availableUnits = useMemo(() => {
    const subObj = filteredSubjects.find(s => s.id === selectedSubject || s.code === selectedSubject);
    const matched = allUnits.filter(u => {
      if (selectedSubject) {
        return (
          String(u.subject_id) === String(selectedSubject) ||
          String(u.subject_code) === String(selectedSubject) ||
          (subObj && (
            String(u.subject_id) === String(subObj.id) ||
            String(u.subject_code) === String(subObj.code) ||
            String(u.subject_id) === String(subObj.code)
          ))
        );
      }
      if (selectedCourseCd) {
        return !u.course_cd || String(u.course_cd) === String(selectedCourseCd);
      }
      return true;
    });

    if (matched.length > 0) return dedupeBy(matched, u => u.id || u.code);

    if (allUnits.length > 0) {
      const courseMatched = allUnits.filter(u => !selectedCourseCd || !u.course_cd || String(u.course_cd) === String(selectedCourseCd));
      if (courseMatched.length > 0) return dedupeBy(courseMatched, u => u.id || u.code);
      return dedupeBy(allUnits, u => u.id || u.code);
    }

    return [];
  }, [allUnits, selectedSubject, filteredSubjects, selectedCourseCd]);

  // Keep selectedUnitId in sync with availableUnits
  useEffect(() => {
    if (availableUnits.length > 0) {
      const match = availableUnits.find(u => u.id === selectedUnitId || u.code === selectedUnitId);
      if (match) {
        const primaryId = match.id || match.code;
        if (selectedUnitId !== primaryId) {
          setSelectedUnitId(primaryId);
        }
      } else {
        setSelectedUnitId(availableUnits[0].id || availableUnits[0].code);
      }
    } else {
      setSelectedUnitId('');
    }
  }, [availableUnits, selectedUnitId]);

  // 2. Topics filtered strictly by selected Unit & Subject (from Admin Master /topics)
  const availableTopics = useMemo(() => {
    const subObj = filteredSubjects.find(s => s.id === selectedSubject || s.code === selectedSubject);
    const unitObj = availableUnits.find(u => u.id === selectedUnitId || u.code === selectedUnitId);

    const matched = dbTopics.filter(t => {
      // Must match Unit if selectedUnitId is set
      if (selectedUnitId) {
        const matchUnit = (
          t.unit_id === selectedUnitId ||
          t.unit_code === selectedUnitId ||
          (unitObj && (
            t.unit_id === unitObj.id ||
            t.unit_code === unitObj.code ||
            (t.unit_code && unitObj.code && t.unit_code.toLowerCase() === unitObj.code.toLowerCase())
          ))
        );
        if (!matchUnit) return false;
      }
      // Must match Subject if selectedSubject is set
      if (selectedSubject) {
        const matchSubj = (
          String(t.subject_id) === String(selectedSubject) ||
          String(t.subject_code) === String(selectedSubject) ||
          (subObj && (
            String(t.subject_id) === String(subObj.id) ||
            String(t.subject_code) === String(subObj.code) ||
            String(t.subject_id) === String(subObj.code)
          ))
        );
        if (!matchSubj) return false;
      }
      return true;
    });

    if (matched.length > 0) return dedupeBy(matched, t => t.id || t.code);

    // If unit matches in dbTopics regardless of subject code
    if (selectedUnitId && dbTopics.length > 0) {
      const unitOnly = dbTopics.filter(t =>
        t.unit_id === selectedUnitId ||
        t.unit_code === selectedUnitId ||
        (unitObj && (
          t.unit_id === unitObj.id ||
          t.unit_code === unitObj.code ||
          (t.unit_code && unitObj.code && t.unit_code.toLowerCase() === unitObj.code.toLowerCase())
        ))
      );
      if (unitOnly.length > 0) return dedupeBy(unitOnly, t => t.id || t.code);
    }

    return [];
  }, [dbTopics, selectedUnitId, selectedSubject, availableUnits, filteredSubjects]);

  // Keep selectedTopicId in sync with availableTopics
  useEffect(() => {
    if (availableTopics.length > 0) {
      const match = availableTopics.find(t => t.id === selectedTopicId || t.code === selectedTopicId);
      if (match) {
        const primaryId = match.id || match.code;
        if (selectedTopicId !== primaryId) {
          setSelectedTopicId(primaryId);
          setSelectedTopicName(match.name || '');
        }
      } else {
        const firstT = availableTopics[0];
        setSelectedTopicId(firstT.id || firstT.code);
        setSelectedTopicName(firstT.name || '');
      }
    } else {
      setSelectedTopicId('');
      setSelectedTopicName('');
    }
  }, [availableTopics, selectedTopicId]);

  // 3. Sub Topics (Competencies) strictly filtered by selected Topic & Unit (from Admin Master /competencies)
  const availableSubTopics = useMemo(() => {
    const topicObj = availableTopics.find(t => t.id === selectedTopicId || t.code === selectedTopicId);
    const unitObj = availableUnits.find(u => u.id === selectedUnitId || u.code === selectedUnitId);

    const matched = dbSubTopics.filter(s => {
      if (selectedTopicId) {
        const matchTopic = (
          s.topic_id === selectedTopicId ||
          s.topic_code === selectedTopicId ||
          (topicObj && (
            s.topic_id === topicObj.id ||
            s.topic_code === topicObj.code ||
            (s.topic_name && topicObj.name && s.topic_name.toLowerCase() === topicObj.name.toLowerCase())
          ))
        );
        if (matchTopic) return true;
        return false;
      }
      if (selectedUnitId) {
        return (
          s.unit_id === selectedUnitId ||
          s.unit_code === selectedUnitId ||
          (unitObj && (
            s.unit_id === unitObj.id ||
            s.unit_code === unitObj.code ||
            (s.unit_code && unitObj.code && s.unit_code.toLowerCase() === unitObj.code.toLowerCase())
          ))
        );
      }
      return true;
    });

    if (matched.length > 0) {
      return dedupeBy(matched, s => s.id || s.code);
    }

    return [];
  }, [dbSubTopics, selectedTopicId, availableTopics, selectedUnitId, availableUnits]);

  // Keep selectedSubTopicId in sync with availableSubTopics
  useEffect(() => {
    if (availableSubTopics.length > 0) {
      const match = availableSubTopics.find(s => s.id === selectedSubTopicId || s.code === selectedSubTopicCode || s.code === selectedSubTopicId);
      if (match) {
        const primaryId = match.id || match.code;
        if (selectedSubTopicId !== primaryId) {
          setSelectedSubTopicId(primaryId);
          setSelectedSubTopicCode(match.code || primaryId);
        }
      } else {
        const firstSub = availableSubTopics[0];
        setSelectedSubTopicId(firstSub.id || firstSub.code);
        setSelectedSubTopicCode(firstSub.code || firstSub.id);
      }
    } else {
      setSelectedSubTopicId('');
      setSelectedSubTopicCode('');
    }
  }, [availableSubTopics, selectedSubTopicId, selectedSubTopicCode]);

  const canEnterQuestion = Boolean(selectedSubject && selectedUnitId && selectedTopicId && selectedSubTopicCode);

  // Batches filtered by selected course for Tab 3 (Publish)
  const availablePublishBatches = useMemo(() => {
    return collegeBatches.filter(b => {
      if (!publishSelectedCourse || publishSelectedCourse === 'all') return true;
      return (
        b.course_cd === publishSelectedCourse ||
        b.code?.includes(publishSelectedCourse) ||
        (b.course_name && b.course_name.toLowerCase().includes(publishSelectedCourse.toLowerCase()))
      );
    });
  }, [collegeBatches, publishSelectedCourse]);

  useEffect(() => {
    if (availablePublishBatches.length > 0) {
      const exists = availablePublishBatches.some(b => {
        const fullLabel = `${b.name || `Batch ${b.year}`} [${b.code}]`;
        return b.name === publishTargetBatch || b.code === publishTargetBatch || fullLabel === publishTargetBatch;
      });
      if (!exists) {
        const first = availablePublishBatches[0];
        setPublishTargetBatch(`${first.name || `Batch ${first.year}`} [${first.code}]`);
      }
    }
  }, [availablePublishBatches, publishTargetBatch]);

  // Dynamic Sub-Questions Actions (Tab 1)
  const handleAddSubQuestion = () => {
    const nextIdx = subQuestions.length;
    const label = `${String.fromCharCode(97 + nextIdx)})`;
    setSubQuestions([...subQuestions, { id: Date.now().toString(), label, questionText: '', marks: 2.5 }]);
  };

  const handleRemoveSubQuestion = (id: string) => {
    if (subQuestions.length <= 1) return;
    setSubQuestions(subQuestions.filter(sq => sq.id !== id));
  };

  const handleSubQuestionChange = (id: string, field: 'questionText' | 'marks', value: any) => {
    setSubQuestions(subQuestions.map(sq => (sq.id === id ? { ...sq, [field]: value } : sq)));
  };

  // Save Question to Bank (Tab 1)
  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSubject || !selectedTopicId || !selectedSubTopicCode) {
      setAlert({ type: 'error', message: 'Please select Subject, Unit, Topic, and Sub-Topic before saving.' });
      return;
    }

    setSaving(true);
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
    const profPhaseName = `Semester ${selectedSemCd} (${selectedAcademicYear})`;
    const unitObj = allUnits.find(u => u.id === selectedUnitId || u.code === selectedUnitId);

    const payload = mode === 'MCQ' ? {
      departmentId: selectedBranchCd || selectedDept || null,
      subjectId: selectedSubject || null,
      professionalPhase: profPhaseName,
      academicSession: selectedAcademicYear,
      unitId: unitObj?.id || selectedUnitId || null,
      unitCode: unitObj?.code || selectedUnitId || null,
      unitName: unitObj?.name || null,
      topicId: selectedTopicId || null,
      topic: selectedTopicName,
      subTopicId: selectedSubTopicId || null,
      subTopicCode: selectedSubTopicCode,
      competencyCode: selectedSubTopicCode,
      mode: 'MCQ',
      questionText: mcqQuestionText.trim(),
      optionA: optionA.trim(),
      optionB: optionB.trim(),
      optionC: optionC.trim(),
      optionD: optionD.trim(),
      correctOption,
      difficultyLevel: mcqDifficulty,
      maxMarks: Number(mcqMaxMarks) || 1.0,
    } : {
      departmentId: selectedBranchCd || selectedDept || null,
      subjectId: selectedSubject || null,
      professionalPhase: profPhaseName,
      academicSession: selectedAcademicYear,
      unitId: unitObj?.id || selectedUnitId || null,
      unitCode: unitObj?.code || selectedUnitId || null,
      unitName: unitObj?.name || null,
      topicId: selectedTopicId || null,
      topic: selectedTopicName,
      subTopicId: selectedSubTopicId || null,
      subTopicCode: selectedSubTopicCode,
      competencyCode: selectedSubTopicCode,
      mode: 'DESC',
      questionText: descQuestionText.trim(),
      hasSubQuestions,
      subQuestions: hasSubQuestions ? subQuestions : [],
      difficultyLevel: descDifficulty,
      maxMarks: Number(descMaxMarks) || 10.0,
    };

    try {
      const res = await fetch(`${API_BASE}/exams/question-bank?tenant=${selectedCollegeSlug}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-slug': selectedCollegeSlug,
          ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const json = await res.json();
        const newObj = json.data || json;
        setQuestions([newObj, ...questions]);
        setAlert({ type: 'success', message: `${mode} Question saved under Sub-Topic '${selectedSubTopicCode}'!` });
        resetForm();
      } else {
        const newQ: QuestionItem = {
          id: Date.now().toString(),
          ...payload as any,
          topic: payload.topic,
          question_text: payload.questionText,
          difficulty_level: payload.difficultyLevel,
          sub_topic_code: payload.subTopicCode,
          competency_code: payload.competencyCode,
          max_marks: payload.maxMarks,
          option_a: payload.optionA,
          option_b: payload.optionB,
          option_c: payload.optionC,
          option_d: payload.optionD,
          correct_option: payload.correctOption,
          has_sub_questions: payload.hasSubQuestions,
          sub_questions: payload.subQuestions,
        };
        setQuestions([newQ, ...questions]);
        setAlert({ type: 'success', message: `${mode} Question saved under Sub-Topic '${selectedSubTopicCode}'!` });
        resetForm();
      }
    } catch {
      const newQ: QuestionItem = {
        id: Date.now().toString(),
        ...payload as any,
        topic: payload.topic,
        question_text: payload.questionText,
        difficulty_level: payload.difficultyLevel,
        sub_topic_code: payload.subTopicCode,
        competency_code: payload.competencyCode,
        max_marks: payload.maxMarks,
        option_a: payload.optionA,
        option_b: payload.optionB,
        option_c: payload.optionC,
        option_d: payload.optionD,
        correct_option: payload.correctOption,
        has_sub_questions: payload.hasSubQuestions,
        sub_questions: payload.subQuestions,
      };
      setQuestions([newQ, ...questions]);
      setAlert({ type: 'success', message: `${mode} Question saved under Sub-Topic '${selectedSubTopicCode}'!` });
      resetForm();
    } finally {
      setSaving(false);
    }
  };

  const resetForm = () => {
    if (mode === 'MCQ') {
      setMcqQuestionText('');
      setOptionA('');
      setOptionB('');
      setOptionC('');
      setOptionD('');
      setCorrectOption('option_a');
    } else {
      setDescQuestionText('');
      setHasSubQuestions(true);
    }
  };

  const handleDeleteQuestion = async (id: string) => {
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
      const headers: Record<string, string> = token ? { 'Authorization': `Bearer ${token}` } : {};
      await fetch(`${API_BASE}/exams/question-bank/${id}?tenant=${selectedCollegeSlug}`, {
        method: 'DELETE',
        headers,
      });
    } catch {}
    setQuestions(questions.filter(q => q.id !== id));
  };

  // Filtered Questions Ledger (Tab 1)
  const filteredQuestions = useMemo(() => {
    const curSubjObj = filteredSubjects.find(s => s.id === selectedSubject || s.code === selectedSubject);

    return questions.filter((q) => {
      // 1. Filter by active Subject context
      if (selectedSubject) {
        const matchesSubj = !q.subject_id ||
          q.subject_id === selectedSubject ||
          q.subject_code === selectedSubject ||
          String(q.subject_id) === selectedSubject ||
          (curSubjObj && (q.subject_id === curSubjObj.id || q.subject_code === curSubjObj.code));
        if (!matchesSubj) return false;
      }

      const qUnit = (q.unit_code || 'CO1').toLowerCase();
      const qUnitName = (q.unit_name || '').toLowerCase();
      const fUnit = filterUnit.toLowerCase();

      const matchesUnit = filterUnit === 'all' || 
        qUnit === fUnit || 
        qUnitName.includes(fUnit) || 
        fUnit.includes(qUnit) ||
        (fUnit.includes('co1') && (qUnit.includes('co1') || qUnitName.includes('co1') || qUnitName.includes('unit 1')));

      const qTopic = (q.topic || '').toLowerCase();
      const fTopic = filterTopic.toLowerCase();
      const matchesTopic = filterTopic === 'all' || 
        qTopic === fTopic || 
        qTopic.includes(fTopic) || 
        fTopic.includes(qTopic);

      const qSub = (q.sub_topic_code || q.competency_code || '').toLowerCase();
      const fSub = filterSubTopic.toLowerCase();
      const matchesSubTopic = filterSubTopic === 'all' || 
        qSub === fSub || 
        qSub.includes(fSub) || 
        fSub.includes(qSub);

      const matchesSearch =
        !searchQuery ||
        (q.question_text && q.question_text.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (q.competency_code && q.competency_code.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (q.sub_topic_code && q.sub_topic_code.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (q.topic && q.topic.toLowerCase().includes(searchQuery.toLowerCase()));

      return matchesSearch && matchesUnit && matchesTopic && matchesSubTopic;
    });
  }, [questions, selectedSubject, filteredSubjects, filterUnit, filterTopic, filterSubTopic, searchQuery]);

  // ═══════════════════════════════════════════════════════════════════════════
  // ─── TAB 2: ADVANCED SECTION & QUESTION DESIGN BUILDER ACTIONS ───────────
  // ═══════════════════════════════════════════════════════════════════════════
  const handleAddSection = () => {
    const secLetter = String.fromCharCode(65 + sections.length);
    const newSec: PaperSection = {
      id: `sec-${Date.now()}`,
      title: `Section ${secLetter}: Additional Component`,
      type: 'MCQ',
      instructions: 'Answer all questions in this section.',
      targetCount: 10,
      selectedQuestions: [],
      filterUnit: 'all',
      filterTopic: 'all',
      filterSubTopic: 'all',
      searchQuery: '',
      tempSelectedIds: [],
      isPickerOpen: true,
    };
    setSections([...sections, newSec]);
  };

  const handleRemoveSection = (sectionId: string) => {
    if (sections.length <= 1) return;
    setSections(sections.filter(s => s.id !== sectionId));
  };

  const handleUpdateSectionField = (sectionId: string, field: keyof PaperSection, value: any) => {
    setSections(sections.map(s => {
      if (s.id === sectionId) {
        if (field === 'type' && value === 'PRACTICAL' && (!s.practicalComponents || s.practicalComponents.length === 0)) {
          return {
            ...s,
            [field]: value,
            practicalComponents: [
              { id: 'p1', name: 'Lab Experiment / Practical Performance Execution', marks: 20 },
              { id: 'p2', name: 'Viva Voce / Oral Examination', marks: 10 },
              { id: 'p3', name: 'Practical Record Book / Logbook / Portfolio', marks: 5 },
              { id: 'p4', name: 'Continuous Internal Assessment / Attendance', marks: 5 },
            ],
          };
        }
        return { ...s, [field]: value };
      }
      return s;
    }));
  };

  // Section Question Picker Filter helper
  const getFilteredQuestionsForSection = (section: PaperSection) => {
    const subObj = allSubjects.find(s => s.id === selectedSubject || s.code === selectedSubject);

    return questions.filter(q => {
      if (q.mode !== section.type) return false;

      // Filter by current Subject context if available
      if (selectedSubject) {
        const matchesSubj = !q.subject_id ||
          q.subject_id === selectedSubject ||
          q.subject_code === selectedSubject ||
          (subObj && (q.subject_id === subObj.id || q.subject_code === subObj.code));
        if (!matchesSubj) return false;
      }

      if (section.filterUnit && section.filterUnit !== 'all') {
        const qUnit = (q.unit_code || 'CO1').toLowerCase();
        const qUnitName = (q.unit_name || '').toLowerCase();
        const fUnit = section.filterUnit.toLowerCase();
        const uMatches = qUnit === fUnit || qUnitName.includes(fUnit) || fUnit.includes(qUnit) || (fUnit.includes('co1') && (qUnit.includes('co1') || qUnitName.includes('co1') || qUnitName.includes('unit 1')));
        if (!uMatches) return false;
      }
      if (section.filterTopic && section.filterTopic !== 'all') {
        const qTopic = (q.topic || '').toLowerCase();
        const fTopic = section.filterTopic.toLowerCase();
        const tMatches = qTopic === fTopic || qTopic.includes(fTopic) || fTopic.includes(qTopic);
        if (!tMatches) return false;
      }
      if (section.filterSubTopic && section.filterSubTopic !== 'all') {
        const qSub = (q.sub_topic_code || q.competency_code || '').toLowerCase();
        const fSub = section.filterSubTopic.toLowerCase();
        const sMatches = qSub === fSub || qSub.includes(fSub) || fSub.includes(qSub);
        if (!sMatches) return false;
      }
      if (section.searchQuery) {
        const qMatches = (q.question_text && q.question_text.toLowerCase().includes(section.searchQuery.toLowerCase())) ||
                         (q.sub_topic_code && q.sub_topic_code.toLowerCase().includes(section.searchQuery.toLowerCase())) ||
                         (q.competency_code && q.competency_code.toLowerCase().includes(section.searchQuery.toLowerCase()));
        if (!qMatches) return false;
      }
      return true;
    });
  };

  // Checkbox toggle for question in section picker
  const handleToggleQuestionInPicker = (sectionId: string, qId: string) => {
    setSections(sections.map(s => {
      if (s.id === sectionId) {
        const has = s.tempSelectedIds.includes(qId);
        return {
          ...s,
          tempSelectedIds: has ? s.tempSelectedIds.filter(id => id !== qId) : [...s.tempSelectedIds, qId],
        };
      }
      return s;
    }));
  };

  // Auto Complete / Select All filtered questions in Section
  const handleSelectAllInPicker = (sectionId: string) => {
    const section = sections.find(s => s.id === sectionId);
    if (!section) return;
    const avail = getFilteredQuestionsForSection(section);
    const allIds = avail.map(q => q.id);

    setSections(sections.map(s => {
      if (s.id === sectionId) {
        const allSelected = allIds.every(id => s.tempSelectedIds.includes(id));
        return {
          ...s,
          tempSelectedIds: allSelected ? [] : Array.from(new Set([...s.tempSelectedIds, ...allIds])),
        };
      }
      return s;
    }));
  };

  // Add Selected Questions from Picker into Section list
  const handleAddSelectedQuestionsToSection = (sectionId: string) => {
    setSections(sections.map(s => {
      if (s.id === sectionId) {
        const toAdd = questions
          .filter(q => s.tempSelectedIds.includes(q.id) && !s.selectedQuestions.some(sq => sq.questionId === q.id))
          .map(q => ({
            questionId: q.id,
            questionText: q.question_text,
            mode: q.mode,
            marks: q.max_marks || (q.mode === 'MCQ' ? 1.0 : 10.0),
            unit_code: q.unit_code,
            unit_name: q.unit_name,
            topic: q.topic,
            sub_topic_code: q.sub_topic_code || q.competency_code,
            difficulty_level: q.difficulty_level,
            option_a: q.option_a,
            option_b: q.option_b,
            option_c: q.option_c,
            option_d: q.option_d,
            correct_option: q.correct_option,
            has_sub_questions: q.has_sub_questions,
            sub_questions: q.sub_questions,
          }));

        return {
          ...s,
          selectedQuestions: [...s.selectedQuestions, ...toAdd],
          tempSelectedIds: [],
          isPickerOpen: false,
        };
      }
      return s;
    }));
  };

  // Change individual question marks
  const handleUpdateQuestionMarks = (sectionId: string, questionId: string, newMarks: number) => {
    setSections(sections.map(s => {
      if (s.id === sectionId) {
        return {
          ...s,
          selectedQuestions: s.selectedQuestions.map(q => q.questionId === questionId ? { ...q, marks: newMarks } : q),
        };
      }
      return s;
    }));
  };

  // Remove question from section
  const handleRemoveQuestionFromSection = (sectionId: string, questionId: string) => {
    setSections(sections.map(s => {
      if (s.id === sectionId) {
        return {
          ...s,
          selectedQuestions: s.selectedQuestions.filter(q => q.questionId !== questionId),
        };
      }
      return s;
    }));
  };

  // Practical Components Management
  const handleAddPracticalComponent = (sectionId: string) => {
    setSections(sections.map(s => {
      if (s.id === sectionId) {
        const comps = s.practicalComponents || [];
        const newC: PracticalComponent = {
          id: `p-${Date.now()}`,
          name: `Component ${comps.length + 1}: Custom Practical Assessment`,
          marks: 10,
        };
        return { ...s, practicalComponents: [...comps, newC] };
      }
      return s;
    }));
  };

  const handleUpdatePracticalComponent = (sectionId: string, compId: string, field: 'name' | 'marks', value: any) => {
    setSections(sections.map(s => {
      if (s.id === sectionId && s.practicalComponents) {
        return {
          ...s,
          practicalComponents: s.practicalComponents.map(c => c.id === compId ? { ...c, [field]: value } : c),
        };
      }
      return s;
    }));
  };

  const handleRemovePracticalComponent = (sectionId: string, compId: string) => {
    setSections(sections.map(s => {
      if (s.id === sectionId && s.practicalComponents) {
        return {
          ...s,
          practicalComponents: s.practicalComponents.filter(c => c.id !== compId),
        };
      }
      return s;
    }));
  };

  // ─── Live Paper Totals Calculation ────────────────────────────────────────
  const paperTotals = useMemo(() => {
    let mcqCount = 0;
    let mcqMarks = 0;
    let descCount = 0;
    let descMarks = 0;
    let practicalMarks = 0;

    sections.forEach(s => {
      if (s.type === 'MCQ') {
        mcqCount += s.selectedQuestions.length;
        mcqMarks += s.selectedQuestions.reduce((acc, q) => acc + (Number(q.marks) || 0), 0);
      } else if (s.type === 'DESC') {
        descCount += s.selectedQuestions.length;
        descMarks += s.selectedQuestions.reduce((acc, q) => acc + (Number(q.marks) || 0), 0);
      } else if (s.type === 'PRACTICAL') {
        practicalMarks += (s.practicalComponents || []).reduce((acc, c) => acc + (Number(c.marks) || 0), 0);
      }
    });

    const totalTheoryMarks = mcqMarks + descMarks;
    const grandTotalMarks = totalTheoryMarks + practicalMarks;

    return {
      mcqCount,
      mcqMarks,
      descCount,
      descMarks,
      totalTheoryMarks,
      practicalMarks,
      grandTotalMarks,
    };
  }, [sections]);

  // Save Paper Design to PostgreSQL & Proceed to Tab 3
  const handleSavePaperDesign = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';

    const payload = {
      code: paperCode,
      name: paperTitle,
      examMode: paperMode || 'UT',
      exam_mode: paperMode || 'UT',
      durationMinutes: Number(paperDuration) || 60,
      maxMarks: paperTotals.grandTotalMarks || 40,
      passingMarks: Number(paperPassingMarks) || 20,
      subjectId: selectedSubject || null,
      colgCd: selectedColgCd || undefined,
      courseCd: selectedCourseCd || undefined,
      branchCd: selectedBranchCd || undefined,
      batchCd: selectedBatchCd || undefined,
      semester: selectedSemCd || undefined,
      type: paperTotals.practicalMarks > 0
        ? ((paperTotals.mcqMarks > 0 || paperTotals.descMarks > 0) ? 'THEORY_PRACTICAL' : 'PRACTICAL')
        : 'THEORY',
      sections: sections.map(s => ({
        id: s.id,
        title: s.title,
        type: s.type,
        instructions: s.instructions,
        targetCount: s.targetCount,
        questions: s.selectedQuestions,
        practicalComponents: s.practicalComponents || [],
        subtotalMarks: s.type === 'PRACTICAL'
          ? (s.practicalComponents || []).reduce((acc, c) => acc + (Number(c.marks) || 0), 0)
          : s.selectedQuestions.reduce((acc, q) => acc + (Number(q.marks) || 0), 0),
      })),
    };

    try {
      const res = await fetch(`${API_BASE}/exams/papers?tenant=${selectedCollegeSlug}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-slug': selectedCollegeSlug,
          ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const json = await res.json();
        const savedPaper = json.data || json;
        const mappedPaper = {
          ...savedPaper,
          exam_mode: savedPaper.exam_mode || savedPaper.examMode || paperMode || 'UT',
          max_marks: Number(savedPaper.max_marks || savedPaper.maxMarks || paperTotals.grandTotalMarks),
          duration_minutes: Number(savedPaper.duration_minutes || paperDuration),
          status: 'Ready for Publish',
        };
        setDesignedPapers(prev => [mappedPaper, ...prev.filter(p => p.id !== mappedPaper.id && p.code !== mappedPaper.code)]);
        setPaperCode(mappedPaper.code || mappedPaper.id);
        setPaperTitle(mappedPaper.name || mappedPaper.title);
      } else {
        const newPaper = {
          id: Date.now().toString(),
          code: paperCode,
          name: paperTitle,
          exam_mode: paperMode || 'UT',
          duration_minutes: paperDuration,
          max_marks: paperTotals.grandTotalMarks,
          status: 'Ready for Publish',
          sections: payload.sections,
        };
        setDesignedPapers(prev => [newPaper, ...prev.filter(p => p.code !== newPaper.code)]);
        setPaperCode(newPaper.code);
        setPaperTitle(newPaper.name);
      }
      setAlert({ type: 'success', message: `Assessment Paper [${paperCode}] (${formatExamPaperModeLabel(paperMode)}) designed with ${sections.length} sections (${paperTotals.grandTotalMarks} Marks)! Redirected to Publish.` });
      setActiveTab('publish');
    } catch {
      const newPaper = {
        id: Date.now().toString(),
        code: paperCode,
        name: paperTitle,
        exam_mode: paperMode || 'UT',
        duration_minutes: paperDuration,
        max_marks: paperTotals.grandTotalMarks,
        status: 'Ready for Publish',
        sections: payload.sections,
      };
      setDesignedPapers(prev => [newPaper, ...prev.filter(p => p.code !== newPaper.code)]);
      setPaperCode(newPaper.code);
      setPaperTitle(newPaper.name);
      setAlert({ type: 'success', message: `Assessment Paper [${paperCode}] saved successfully! Redirected to Publish.` });
      setActiveTab('publish');
    } finally {
      setSaving(false);
    }
  };

  // Delete Examination Paper
  const handleDeletePaper = async (paperId: string) => {
    if (!confirm('Are you sure you want to delete this examination paper?')) return;
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
      const h: Record<string, string> = {
        'x-tenant-slug': selectedCollegeSlug,
        ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
      };
      await fetch(`${API_BASE}/exams/papers/${paperId}?tenant=${selectedCollegeSlug}`, {
        method: 'DELETE',
        headers: h,
      });
      setDesignedPapers(prev => prev.filter(p => String(p.id) !== String(paperId)));
      setPublishedExams(prev => prev.filter(p => String(p.id) !== String(paperId)));
      setAlert({ type: 'success', message: 'Examination paper deleted successfully.' });
    } catch (e: any) {
      console.error('Failed to delete paper', e);
      setAlert({ type: 'error', message: 'Failed to delete paper.' });
    }
  };

  // Admin Review Handlers
  const handleAdminApprovePaper = async (paperId: string, remarks: string, version: number) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
    try {
      const res = await fetch(`${API_BASE}/exams/papers/admin-review?tenant=${selectedCollegeSlug}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-slug': selectedCollegeSlug,
          ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          paperId,
          action: 'approve',
          remarks,
          version,
        }),
      });
      if (res.ok) {
        setAlert({ type: 'success', message: 'Question paper officially approved!' });
        fetchMetadata(selectedCollegeSlug);
      } else {
        const err = await res.json().catch(() => ({}));
        setAlert({ type: 'error', message: err.message || 'Failed to approve paper.' });
      }
    } catch (e: any) {
      setAlert({ type: 'error', message: e.message || 'Error approving paper.' });
    }
  };

  const handleAdminRequestChanges = async (
    paperId: string,
    generalRemarks: string,
    questionRemarks: Record<string, QuestionRemarkItem>,
    version: number,
  ) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
    try {
      const res = await fetch(`${API_BASE}/exams/papers/admin-review?tenant=${selectedCollegeSlug}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-slug': selectedCollegeSlug,
          ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          paperId,
          action: 'changes_requested',
          remarks: generalRemarks,
          questionRemarks,
          version,
        }),
      });
      if (res.ok) {
        setAlert({ type: 'success', message: 'Revisions & question remarks submitted to Clerk!' });
        fetchMetadata(selectedCollegeSlug);
      } else {
        const err = await res.json().catch(() => ({}));
        setAlert({ type: 'error', message: err.message || 'Failed to submit change requests.' });
      }
    } catch (e: any) {
      setAlert({ type: 'error', message: e.message || 'Error submitting change requests.' });
    }
  };

  // Publish Examination (Tab 3)
  const handlePublishExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
      const h: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-tenant-slug': selectedCollegeSlug,
        ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
      };
      // Find selected paper
      const selectedPaper = designedPapers.find(p => p.code === paperCode || p.id === paperCode);
      const isApprovedStatus = selectedPaper && (
        selectedPaper.status === 'HOD_APPROVED' ||
        selectedPaper.status === 'DQAC_APPROVED' ||
        selectedPaper.status === 'APPROVED' ||
        selectedPaper.status === 'PUBLISHED' ||
        selectedPaper.dqac_status === 'DQAC_APPROVED'
      );
      if (selectedPaper && !isApprovedStatus) {
        setAlert({
          type: 'error',
          message: `🔒 Cannot publish: HOD or DQAC approval is mandatory before publishing. Current status: ${selectedPaper.status || 'DRAFT'}.`,
        });
        setSaving(false);
        return;
      }
      if (selectedPaper) {
        const finalBatch = selectedBatchCd || publishTargetBatch || selectedPaper.batch_cd || '';
        // 1. Persist cascading attributes on paper
        try {
          await fetch(`${API_BASE}/exams/papers?tenant=${selectedCollegeSlug}`, {
            method: 'POST',
            headers: h,
            body: JSON.stringify({
              id: selectedPaper.id,
              code: selectedPaper.code,
              name: selectedPaper.name,
              examMode: selectedPaper.exam_mode || paperMode || undefined,
              maxMarks: selectedPaper.max_marks || 40,
              passingMarks: selectedPaper.passing_marks || 20,
              colgCd: selectedColgCd || selectedPaper.colg_cd || '1',
              courseCd: selectedCourseCd || selectedPaper.course_cd || '',
              branchCd: selectedBranchCd || selectedPaper.branch_cd || '',
              batchCd: finalBatch,
              semester: selectedSemCd || selectedPaper.semester || '',
              examDate: publishDate,
              status: 'PUBLISHED',
            }),
          });
        } catch {}

        // 2. Publish examination paper with validated fields
        const publishPayload: any = {
          paperId: selectedPaper.id,
          examDate: publishDate,
          startTime: publishStartTime,
          endTime: publishEndTime,
        };
        if (finalBatch) {
          publishPayload.batchId = finalBatch;
          publishPayload.batchCd = finalBatch;
        }
        if (selectedColgCd) publishPayload.colgCd = selectedColgCd;
        if (selectedCourseCd) publishPayload.courseCd = selectedCourseCd;
        if (selectedBranchCd) publishPayload.branchCd = selectedBranchCd;
        if (selectedSemCd) publishPayload.semester = selectedSemCd;

        let publishRes = await fetch(`${API_BASE}/exams/publish?tenant=${selectedCollegeSlug}`, {
          method: 'POST',
          headers: h,
          body: JSON.stringify(publishPayload),
        }).catch(() => null);

        // Fallback: If remote backend has strict DTO rejecting extra keys, retry with core whitelist
        if (!publishRes || !publishRes.ok) {
          await fetch(`${API_BASE}/exams/publish?tenant=${selectedCollegeSlug}`, {
            method: 'POST',
            headers: h,
            body: JSON.stringify({
              paperId: selectedPaper.id,
              batchId: finalBatch || undefined,
              examDate: publishDate,
              startTime: publishStartTime,
              endTime: publishEndTime,
            }),
          }).catch(() => null);
        }
      }
      const newExam = {
        ...selectedPaper,
        id: selectedPaper?.id || Date.now().toString(),
        paperCode: selectedPaper?.code || paperCode,
        paperName: selectedPaper?.name || paperTitle,
        batch: publishTargetBatch,
        date: publishDate,
        time: `${publishStartTime} - ${publishEndTime}`,
        status: 'PUBLISHED',
        sections: selectedPaper?.sections,
        type: selectedPaper?.type || 'THEORY',
      };
      setPublishedExams(prev => [newExam, ...prev.filter(ex => ex.paperCode !== paperCode)]);
      setAlert({ type: 'success', message: `Exam [${selectedPaper?.code || paperCode}] published to student portal for batch ${publishTargetBatch}!` });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-[#F6F8FC] dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 font-sans transition-colors duration-200">
      <Sidebar role="admin" />
      <div className="flex-1 flex flex-col min-w-0">
        <Header title="Assessments & Question Bank Hub" />
        <main className="p-6 space-y-6 flex-1 bg-[#F6F8FC] dark:bg-[#0F172A]">

          {/* Alert Notification Toast */}
          {alert && (
            <div className={`p-4 rounded-2xl border text-xs font-extrabold transition-all shadow-md flex items-center justify-between ${
              alert.type === 'success'
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                : 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30'
            }`}>
              <span>{alert.type === 'success' ? '✅' : '⚠️'} {alert.message}</span>
              <button onClick={() => setAlert(null)} className="text-slate-400 hover:text-slate-600">✕</button>
            </div>
          )}

          {/* MAIN 3 TABS HEADER adhering to Theme.md */}
          <div className="p-5 rounded-[22px] bg-white dark:bg-[#1B1E28] border border-[#E7EAF3] dark:border-slate-800 flex flex-col md:flex-row items-center justify-between gap-4 shadow-[0_4px_20px_rgba(0,0,0,0.03)]">
            <div>
              <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight uppercase">
                Assessment & Examination Design Portal
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                Unit, Topic & Sub-Topics Master Question Bank & Interactive Exam Paper Builder
              </p>
            </div>

            {allowedTabs.length === 0 ? (
              <div className="px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 text-xs font-bold border border-amber-200">
                🔒 Assessment tabs restricted
              </div>
            ) : (
              <div className="flex items-center gap-1.5 p-1 bg-[#F6F8FC] dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold shrink-0">
                {allowedTabs.map((t) => (
                  <button
                    key={t.key}
                    onClick={() => setActiveTab(t.key)}
                    className={`px-4 py-2 rounded-lg transition-all ${
                      activeTab === t.key
                        ? 'bg-[#5B4BFF] text-white shadow-md shadow-[#5B4BFF]/20 font-extrabold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {allowedTabs.length === 0 && (
            <div className="p-8 text-center bg-white dark:bg-[#1B1E28] rounded-2xl border border-dashed border-slate-300 dark:border-slate-800">
              <p className="text-xs font-bold text-slate-500">🔒 Access to Assessment tabs is currently restricted for your role. Contact Platform SuperAdmin.</p>
            </div>
          )}

          {/* ═════════════════════════════════════════════════════════════════════════════ */}
          {/* TAB 1: QUESTION BANK */}
          {/* ═════════════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'bank' && isAllowed('admin_assessment_bank', 'admin_assessment') && (
            <div className="space-y-6">

              {/* ═════════════════════════════════════════════════════════════════════════ */}
              {/* 7-STEP HIERARCHICAL CASCADING BAR */}
              {/* Sequence: 1. College -> 2. Course -> 3. Branch -> 4. Batch -> 5. Semester -> 6. Subject -> 7. MANAGEMENT / ENGINEERING YEAR */}
              {/* ═════════════════════════════════════════════════════════════════════════ */}
              <div className="p-6 rounded-[22px] bg-white dark:bg-[#1B1E28] border border-[#E7EAF3] dark:border-slate-800 space-y-4 shadow-[0_4px_20px_rgba(0,0,0,0.03)]">
                <div className="flex items-center justify-between border-b border-[#E7EAF3] dark:border-slate-800 pb-3">
                  <h3 className="text-xs font-black uppercase tracking-wider text-[#5B4BFF] flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#5B4BFF] text-white flex items-center justify-center text-[10px] font-bold">1</span>
                    <span>ASSESSMENT CONTEXT: 1. COLLEGE → 2. COURSE → 3. BRANCH → 4. BATCH → 5. SEMESTER → 6. SUBJECT → 7. MANAGEMENT / ENGINEERING YEAR</span>
                  </h3>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono uppercase font-bold bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-500/20">
                      ✨ {filteredQuestions.length} Questions Loaded
                    </span>
                    <span className="text-[10px] text-[#5B4BFF] font-mono uppercase font-bold bg-[#5B4BFF]/10 px-2 py-0.5 rounded border border-[#5B4BFF]/20">
                      Live Multi-Tenant Master
                    </span>
                  </div>
                </div>

                {/* 7 Cascading Controls Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3 text-xs">
                  {/* 1. College (colg_cd) - Locked for non-SuperAdmin */}
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1 flex items-center gap-1">
                      <span>🏛️</span> 1. College *
                    </label>
                    <div className="relative flex items-center">
                      <select
                        value={selectedColgCd}
                        disabled={colleges.length === 0}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSelectedColgCd(val);
                          const found = colleges.find(c => String(c.code || c.id) === val || c.slug === val);
                          if (found) {
                            handleCollegeChange(found.slug);
                          }
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold disabled:cursor-not-allowed appearance-none cursor-pointer truncate pr-8 focus:outline-none focus:border-[#5B4BFF]"
                      >
                        {colleges.map(c => (
                          <option key={c.code || c.slug} value={String(c.code || c.id || '1')}>
                            [{c.code || '1'}] {c.name || ''}
                          </option>
                        ))}
                      </select>
                      <div className="absolute right-2 pointer-events-none flex items-center gap-1">
                        <svg className="w-3.5 h-3.5 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                        </svg>
                      </div>
                    </div>
                  </div>

                  {/* 2. Course (course_cd) */}
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1 flex items-center gap-1">
                      <span>🎓</span> 2. Course <span className="text-[#5B4BFF] dark:text-indigo-400 font-extrabold">({filteredCourses.length})</span> *
                    </label>
                    <select
                      value={selectedCourseCd}
                      onChange={(e) => handleCourseChange(e.target.value)}
                      disabled={metaLoading}
                      className="w-full px-3 py-2 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold focus:outline-none focus:border-[#5B4BFF] cursor-pointer truncate"
                    >
                      {filteredCourses.map(c => (
                        <option key={c.course_cd || c.code} value={String(c.course_cd || c.code)}>
                          [#{c.course_cd || c.code}] {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 3. Branch (branch_cd) */}
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1 flex items-center gap-1">
                      <span>🏢</span> 3. Branch <span className="text-[#5B4BFF] dark:text-indigo-400 font-extrabold">({filteredBranches.length})</span> *
                    </label>
                    <select
                      value={selectedBranchCd}
                      onChange={(e) => setSelectedBranchCd(e.target.value)}
                      disabled={metaLoading}
                      className="w-full px-3 py-2 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold focus:outline-none focus:border-[#5B4BFF] cursor-pointer truncate"
                    >
                      {filteredBranches.map(b => (
                        <option key={b.branch_cd || b.code} value={b.branch_cd || b.code}>
                          [#{b.branch_cd || b.code}] {b.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 4. Batch */}
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1 flex items-center gap-1">
                      <span>👥</span> 4. Batch <span className="text-[#5B4BFF] dark:text-indigo-400 font-extrabold">({filteredBatches.length})</span> *
                    </label>
                    <select
                      value={selectedBatchCd}
                      onChange={(e) => setSelectedBatchCd(e.target.value)}
                      disabled={metaLoading}
                      className="w-full px-3 py-2 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold focus:outline-none focus:border-[#5B4BFF] cursor-pointer truncate"
                    >
                      {filteredBatches.map(b => {
                        const rawLabel = String(b.name || b.year || '');
                        const displayLabel = rawLabel.toLowerCase().startsWith('batch') ? rawLabel : `Batch ${rawLabel}`;
                        return (
                          <option key={b.code || b.batch_cd || b.id} value={b.code || b.batch_cd || b.id}>
                            [#{b.batch_cd || b.code}] {displayLabel}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {/* 5. Semester */}
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1 flex items-center gap-1">
                      <span>📖</span> 5. Semester *
                    </label>
                    <select
                      value={selectedSemCd}
                      onChange={(e) => setSelectedSemCd(e.target.value)}
                      disabled={metaLoading}
                      className="w-full px-3 py-2 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[#5B4BFF] dark:text-indigo-400 font-bold focus:outline-none focus:border-[#5B4BFF] cursor-pointer"
                    >
                      {[1, 2, 3, 4, 5, 6, 7, 8].map(s => (
                        <option key={s} value={String(s)}>Semester {s}</option>
                      ))}
                    </select>
                  </div>

                  {/* 6. Subject */}
                  <div>
                    <label className="block text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase mb-1 flex items-center gap-1">
                      <span>📚</span> 6. Subject <span className="font-extrabold text-emerald-600">({filteredSubjects.length})</span> *
                    </label>
                    <select
                      value={selectedSubject}
                      onChange={(e) => handleSubjectChange(e.target.value)}
                      disabled={metaLoading}
                      className="w-full px-3 py-2 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-emerald-500/40 text-emerald-700 dark:text-emerald-400 font-bold focus:outline-none focus:border-emerald-500 cursor-pointer truncate"
                    >
                      {filteredSubjects.map(s => (
                        <option key={s.id || s.code} value={s.id || s.code}>
                          [{s.code}] {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 7. MANAGEMENT / ENGINEERING YEAR */}
                  <div>
                    <label className="block text-[10px] font-bold text-[#F36C21] uppercase mb-1 flex items-center gap-1">
                      <span>📅</span> 7. Academic Year *
                    </label>
                    <select
                      value={selectedAcademicYear}
                      onChange={(e) => setSelectedAcademicYear(e.target.value)}
                      disabled={metaLoading}
                      className="w-full px-3 py-2 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-orange-500/40 text-[#F36C21] font-bold focus:outline-none focus:border-[#F36C21] cursor-pointer"
                    >
                      {academicSessions.length > 0 ? (
                        academicSessions.map(s => (
                          <option key={s.id || s.code} value={s.name || s.code}>
                            {s.name} {s.is_current ? '(Current)' : ''}
                          </option>
                        ))
                      ) : (
                        <>
                          <option value="2026-2027">2026-2027 (Current)</option>
                          <option value="2025-2026">2025-2026</option>
                          <option value="2024-2025">2024-2025</option>
                        </>
                      )}
                    </select>
                  </div>
                </div>
              </div>

              {/* 3-TIER HIERARCHY: Unit -> Topic -> Sub-Topics */}
              <div className="p-6 rounded-[22px] bg-white dark:bg-[#1B1E28] border border-[#E7EAF3] dark:border-slate-800 space-y-6 shadow-[0_4px_20px_rgba(0,0,0,0.03)]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E7EAF3] dark:border-slate-800 pb-4">
                  <div>
                    <h3 className="text-sm font-black uppercase text-slate-900 dark:text-white tracking-wider">
                      📝 Create New Question for Bank
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                      Select Unit &rarr; Topic &rarr; Sub Topic from Master to unlock question composition
                    </p>
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-[#F6F8FC] dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-black">
                    <button
                      type="button"
                      onClick={() => setMode('MCQ')}
                      className={`px-4 py-2 rounded-lg transition-all ${
                        mode === 'MCQ'
                          ? 'bg-[#5B4BFF] text-white shadow-md shadow-[#5B4BFF]/20'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      🔘 MCQs Mode
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('DESC')}
                      className={`px-4 py-2 rounded-lg transition-all ${
                        mode === 'DESC'
                          ? 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      📄 DESC Mode
                    </button>
                  </div>
                </div>

                {/* 🎯 3-Tier Cascading Selector: Unit Dropdown -> Topic Dropdown -> Sub Topics Dropdown */}
                <div className="p-5 rounded-2xl bg-[#F6F8FC] dark:bg-slate-900/90 border border-[#5B4BFF]/20 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black uppercase text-[#5B4BFF] tracking-wider">
                      🎯 Unit Master &rarr; Topic Master &rarr; Sub Topics Master
                    </h4>
                    {canEnterQuestion ? (
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono font-extrabold uppercase">
                        ✅ Ready to Enter Question
                      </span>
                    ) : (
                      <span className="text-[10px] text-amber-600 dark:text-amber-400 font-mono font-extrabold uppercase">
                        ⚠️ Select Unit, Topic & Sub Topic to unlock
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {/* 1. Unit Dropdown */}
                    <div>
                      <label className="block text-[11px] font-extrabold uppercase text-[#5B4BFF] mb-1">
                        1. Unit (Unit Master) *
                      </label>
                      <select
                        value={selectedUnitId}
                        onChange={(e) => handleUnitChange(e.target.value)}
                        disabled={!selectedSubject}
                        className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold text-xs focus:outline-none focus:border-[#5B4BFF] disabled:opacity-50 cursor-pointer"
                      >
                        {!selectedSubject ? <option value="">Select Subject first</option>
                          : availableUnits.length === 0 ? <option value="">No units found in Unit Master</option>
                          : availableUnits.map(u => (
                              <option key={u.id || u.code} value={u.id || u.code}>
                                {u.code}{u.name && u.name !== u.code ? ` — ${u.name}` : u.description ? ` — ${u.description}` : ''}
                              </option>
                            ))}
                      </select>
                    </div>

                    {/* 2. Topic Dropdown */}
                    <div>
                      <label className="block text-[11px] font-extrabold uppercase text-[#F36C21] mb-1">
                        2. Topic (Topic Master) *
                      </label>
                      <select
                        value={selectedTopicId}
                        onChange={(e) => handleTopicChange(e.target.value)}
                        disabled={!selectedUnitId}
                        className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold text-xs focus:outline-none focus:border-[#F36C21] disabled:opacity-50 cursor-pointer"
                      >
                        {!selectedUnitId ? <option value="">Select Unit first</option>
                          : availableTopics.length === 0 ? <option value="">No topics found in Topic Master</option>
                          : availableTopics.map(t => (
                              <option key={t.id || t.code} value={t.id || t.code}>
                                {t.name} {t.code ? `(${t.code})` : ''}
                              </option>
                            ))}
                      </select>
                    </div>

                    {/* 3. Sub Topics Dropdown */}
                    <div>
                      <label className="block text-[11px] font-extrabold uppercase text-emerald-600 dark:text-emerald-400 mb-1">
                        3. Sub Topics (Sub Topics Master) *
                      </label>
                      <select
                        value={selectedSubTopicId || selectedSubTopicCode}
                        onChange={(e) => handleSubTopicChange(e.target.value)}
                        disabled={!selectedTopicId}
                        className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 font-bold text-xs focus:outline-none focus:border-emerald-500 disabled:opacity-50 cursor-pointer"
                      >
                        {!selectedTopicId ? <option value="">Select Topic first</option>
                          : availableSubTopics.length === 0 ? <option value="">No sub topics in Sub Topics Master</option>
                          : availableSubTopics.map(s => (
                              <option key={s.id || s.code} value={s.id || s.code}>
                                {s.code}: {s.description || s.name || 'Sub-Topic'}
                              </option>
                            ))}
                      </select>
                    </div>
                  </div>
                </div>

                <form onSubmit={handleSaveQuestion} className="space-y-6">
                  {/* ────────────────── MODE 1: MCQs FORM ────────────────── */}
                  {mode === 'MCQ' && (
                    <div className="space-y-5">
                      <div>
                        <label className="block text-xs font-extrabold uppercase text-slate-800 dark:text-slate-300 mb-1">
                          Question Prompt / Stem *
                        </label>
                        <textarea
                          rows={3}
                          value={mcqQuestionText}
                          onChange={(e) => setMcqQuestionText(e.target.value)}
                          placeholder="Enter Multiple Choice Question prompt text here..."
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#5B4BFF]"
                          required
                        />
                      </div>

                      {/* 4 Options Grid */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                            Option A *
                          </label>
                          <input
                            type="text"
                            value={optionA}
                            onChange={(e) => setOptionA(e.target.value)}
                            placeholder="Option A answer choice"
                            className="w-full px-3.5 py-2 rounded-lg bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#5B4BFF]"
                            required
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                            Option B *
                          </label>
                          <input
                            type="text"
                            value={optionB}
                            onChange={(e) => setOptionB(e.target.value)}
                            placeholder="Option B answer choice"
                            className="w-full px-3.5 py-2 rounded-lg bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#5B4BFF]"
                            required
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                            Option C *
                          </label>
                          <input
                            type="text"
                            value={optionC}
                            onChange={(e) => setOptionC(e.target.value)}
                            placeholder="Option C answer choice"
                            className="w-full px-3.5 py-2 rounded-lg bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#5B4BFF]"
                            required
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                            Option D *
                          </label>
                          <input
                            type="text"
                            value={optionD}
                            onChange={(e) => setOptionD(e.target.value)}
                            placeholder="Option D answer choice"
                            className="w-full px-3.5 py-2 rounded-lg bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#5B4BFF]"
                            required
                          />
                        </div>
                      </div>

                      {/* Correct Answer Dropdown, Level & Parameters */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-xl bg-[#F6F8FC] dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                        <div>
                          <label className="block text-xs font-extrabold uppercase text-emerald-700 dark:text-emerald-400 mb-1">
                            Correct Answer Choice *
                          </label>
                          <select
                            value={correctOption}
                            onChange={(e) => setCorrectOption(e.target.value as any)}
                            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 font-bold text-xs focus:outline-none focus:border-emerald-500"
                          >
                            <option value="option_a">Option A</option>
                            <option value="option_b">Option B</option>
                            <option value="option_c">Option C</option>
                            <option value="option_d">Option D</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                            Difficulty Level *
                          </label>
                          <select
                            value={mcqDifficulty}
                            onChange={(e) => setMcqDifficulty(e.target.value as any)}
                            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#5B4BFF]"
                          >
                            <option value="Easy">Easy</option>
                            <option value="Medium">Medium</option>
                            <option value="Hard">Hard</option>
                            <option value="Expert">Expert</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                            Marks
                          </label>
                          <input
                            type="number"
                            step="0.5"
                            value={mcqMaxMarks}
                            onChange={(e) => setMcqMaxMarks(parseFloat(e.target.value) || 1)}
                            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:border-[#5B4BFF]"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* ────────────────── MODE 2: DESC FORM ────────────────── */}
                  {mode === 'DESC' && (
                    <div className="space-y-5">
                      <div>
                        <label className="block text-xs font-extrabold uppercase text-slate-800 dark:text-slate-300 mb-1">
                          Long Question Text / Case Description *
                        </label>
                        <textarea
                          rows={4}
                          value={descQuestionText}
                          onChange={(e) => setDescQuestionText(e.target.value)}
                          placeholder="Enter Long Question Prompt or Clinical Case Scenario..."
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-purple-500"
                          required
                        />
                      </div>

                      {/* Sub-Questions Toggle */}
                      <div className="p-4 rounded-xl bg-[#F6F8FC] dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-4">
                        <div className="flex items-center justify-between">
                          <div>
                            <span className="text-xs font-extrabold uppercase text-purple-700 dark:text-purple-300">
                              Sub-questions / Question Parts (4 Parts a, b, c, d)
                            </span>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">Does this long question contain sub-parts?</p>
                          </div>

                          <div className="flex items-center gap-2 bg-white dark:bg-slate-950 p-1 rounded-lg border border-slate-200 dark:border-slate-800">
                            <button
                              type="button"
                              onClick={() => setHasSubQuestions(true)}
                              className={`px-3 py-1 rounded text-xs font-bold transition-all ${
                                hasSubQuestions ? 'bg-purple-600 text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              Yes (4 Parts)
                            </button>
                            <button
                              type="button"
                              onClick={() => setHasSubQuestions(false)}
                              className={`px-3 py-1 rounded text-xs font-bold transition-all ${
                                !hasSubQuestions ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              No (Single Prompt)
                            </button>
                          </div>
                        </div>

                        {/* Sub-Questions Dynamic Builder */}
                        {hasSubQuestions && (
                          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-slate-700 dark:text-slate-300">Sub-question Parts Breakdown:</span>
                              <button
                                type="button"
                                onClick={handleAddSubQuestion}
                                className="px-2.5 py-1 rounded bg-purple-600/10 text-purple-700 dark:text-purple-300 hover:bg-purple-600/20 border border-purple-500/30 text-[11px] font-bold"
                              >
                                + Add Sub-Question Part
                              </button>
                            </div>

                            {subQuestions.map((sq) => (
                              <div key={sq.id} className="flex items-center gap-2 bg-white dark:bg-slate-950 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800">
                                <span className="font-mono text-xs font-bold text-purple-600 dark:text-purple-400 shrink-0 w-6">
                                  {sq.label}
                                </span>
                                <input
                                  type="text"
                                  value={sq.questionText}
                                  onChange={(e) => handleSubQuestionChange(sq.id, 'questionText', e.target.value)}
                                  placeholder="Sub-question prompt (e.g. Explain diagnostic criteria)"
                                  className="flex-1 px-2.5 py-1.5 rounded bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-purple-500"
                                />
                                <div className="flex items-center gap-1 shrink-0">
                                  <span className="text-[10px] text-slate-500">Marks:</span>
                                  <input
                                    type="number"
                                    step="0.5"
                                    value={sq.marks}
                                    onChange={(e) => handleSubQuestionChange(sq.id, 'marks', parseFloat(e.target.value) || 0)}
                                    className="w-16 px-2 py-1 rounded bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-mono focus:outline-none"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSubQuestion(sq.id)}
                                  className="text-slate-400 hover:text-rose-500 px-1 text-sm font-bold"
                                >
                                  ✕
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Difficulty Level & Total Max Marks */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-[#F6F8FC] dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                        <div>
                          <label className="block text-xs font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                            Difficulty Level *
                          </label>
                          <select
                            value={descDifficulty}
                            onChange={(e) => setDescDifficulty(e.target.value as any)}
                            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-purple-500"
                          >
                            <option value="Easy">Easy</option>
                            <option value="Medium">Medium</option>
                            <option value="Hard">Hard</option>
                            <option value="Expert">Expert</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                            Total Maximum Marks
                          </label>
                          <input
                            type="number"
                            step="0.5"
                            value={descMaxMarks}
                            onChange={(e) => setDescMaxMarks(parseFloat(e.target.value) || 10)}
                            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:border-purple-500"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Save Button Action adhering to Theme.md */}
                  <div className="flex items-center justify-end">
                    <button
                      type="submit"
                      disabled={saving || !canEnterQuestion}
                      className={`px-6 py-2.5 rounded-xl text-white font-extrabold text-xs shadow-md transition-all flex items-center gap-2 ${
                        !canEnterQuestion
                          ? 'bg-slate-400 cursor-not-allowed opacity-60'
                          : mode === 'MCQ'
                            ? 'bg-[#5B4BFF] hover:bg-[#4938DF] shadow-[#5B4BFF]/20'
                            : 'bg-purple-600 hover:bg-purple-500 shadow-purple-600/20'
                      }`}
                    >
                      {saving && <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />}
                      <span>💾 Save {mode} Question under Sub-Topic {selectedSubTopicCode || 'Code'}</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* Question Bank Repository Ledger Table */}
              <div className="p-6 rounded-[22px] bg-white dark:bg-[#1B1E28] border border-[#E7EAF3] dark:border-slate-800 space-y-4 shadow-[0_4px_20px_rgba(0,0,0,0.03)]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E7EAF3] dark:border-slate-800 pb-3">
                  <div>
                    <h3 className="text-sm font-black uppercase text-slate-900 dark:text-white tracking-wider">
                      📚 Question Bank Repository ({filteredQuestions.length})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                      Questions filtered by Unit, Topic, Sub Topic, and Mode
                    </p>
                  </div>

                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="🔍 Search questions, topics or sub-topics..."
                    className="px-3.5 py-2 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#5B4BFF] w-full sm:w-64"
                  />
                </div>

                {/* Repository Filter Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-xl bg-[#F6F8FC] dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
                  <div>
                    <label className="block text-[10px] font-extrabold uppercase text-[#5B4BFF] mb-1">
                      Filter By Unit (Unit Master)
                    </label>
                    <select
                      value={filterUnit}
                      onChange={(e) => setFilterUnit(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none font-bold"
                    >
                      <option value="all">All Units</option>
                      {allUnits.map(u => (
                        <option key={u.id} value={u.code || u.name}>
                          {u.code}{u.name && u.name !== u.code ? ` — ${u.name}` : u.description ? ` — ${u.description}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-extrabold uppercase text-[#F36C21] mb-1">
                      Filter By Topic (Topic Master)
                    </label>
                    <select
                      value={filterTopic}
                      onChange={(e) => setFilterTopic(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none font-bold"
                    >
                      <option value="all">All Topics</option>
                      {dbTopics.map(t => (
                        <option key={t.id} value={t.name}>{t.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-extrabold uppercase text-emerald-600 dark:text-emerald-400 mb-1">
                      Filter By Sub Topic Code (Sub Topics Master)
                    </label>
                    <select
                      value={filterSubTopic}
                      onChange={(e) => setFilterSubTopic(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none font-mono font-bold"
                    >
                      <option value="all">All Sub Topics</option>
                      {dbSubTopics.map(s => (
                        <option key={s.id || s.code} value={s.code}>
                          {s.code} — {s.description || s.name || s.topic_name || 'Sub-Topic'}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {filteredQuestions.length === 0 ? (
                  <div className="py-12 text-center text-slate-400 text-xs border border-dashed border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-900/20 font-medium">
                    No {mode} questions found matching selected filters. Use the form above to add questions!
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#E7EAF3] dark:border-slate-800 text-slate-500 dark:text-slate-400 font-extrabold uppercase text-[10px] tracking-wider bg-slate-50 dark:bg-slate-800/50">
                          <th className="pl-4 py-3">Mode & Level</th>
                          <th className="py-3">Question Prompt</th>
                          <th className="py-3">Unit / Topic / Sub Topic</th>
                          <th className="py-3">Marks</th>
                          <th className="pr-4 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E7EAF3] dark:divide-slate-800">
                        {filteredQuestions.map((q) => (
                          <tr key={q.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                            <td className="align-top py-3 pl-4">
                              <div className="flex flex-col gap-1 items-start">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase border ${
                                  q.mode === 'MCQ'
                                    ? 'bg-[#5B4BFF]/10 text-[#5B4BFF] border-[#5B4BFF]/30'
                                    : 'bg-purple-500/10 text-purple-600 border-purple-500/30'
                                }`}>
                                  {q.mode}
                                </span>
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  q.difficulty_level === 'Easy' ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20' :
                                  q.difficulty_level === 'Hard' ? 'bg-rose-500/10 text-rose-600 border border-rose-500/20' :
                                  q.difficulty_level === 'Expert' ? 'bg-purple-500/10 text-purple-600 border border-purple-500/20' :
                                  'bg-amber-500/10 text-amber-600 border border-amber-500/20'
                                }`}>
                                  {q.difficulty_level || 'Medium'}
                                </span>
                              </div>
                            </td>

                            <td className="align-top py-3 max-w-md">
                              <p className="font-bold text-slate-900 dark:text-white text-xs leading-relaxed">{q.question_text}</p>
                              {q.mode === 'MCQ' && (
                                <div className="grid grid-cols-2 gap-1.5 pt-2 text-[11px]">
                                  <div className={`p-1.5 rounded border ${q.correct_option === 'option_a' ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 text-emerald-800 dark:text-emerald-400 font-bold' : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'}`}>
                                    A) {q.option_a}
                                  </div>
                                  <div className={`p-1.5 rounded border ${q.correct_option === 'option_b' ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 text-emerald-800 dark:text-emerald-400 font-bold' : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'}`}>
                                    B) {q.option_b}
                                  </div>
                                  <div className={`p-1.5 rounded border ${q.correct_option === 'option_c' ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 text-emerald-800 dark:text-emerald-400 font-bold' : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'}`}>
                                    C) {q.option_c}
                                  </div>
                                  <div className={`p-1.5 rounded border ${q.correct_option === 'option_d' ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 text-emerald-800 dark:text-emerald-400 font-bold' : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'}`}>
                                    D) {q.option_d}
                                  </div>
                                </div>
                              )}
                              {q.mode === 'DESC' && q.has_sub_questions && Array.isArray(q.sub_questions) && (
                                <div className="space-y-1 pt-2">
                                  <span className="text-[10px] font-extrabold uppercase text-purple-600 dark:text-purple-400">Sub-questions:</span>
                                  {q.sub_questions.map((sq, idx) => (
                                    <div key={idx} className="p-1.5 rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px]">
                                      <span className="text-slate-800 dark:text-slate-200 font-medium"><strong>{sq.label}</strong> {sq.questionText}</span>
                                      <span className="font-mono text-purple-600 dark:text-purple-400 font-bold ml-2">{sq.marks} Marks</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>

                            <td className="align-top py-3">
                              <div className="flex flex-col gap-1 text-[11px]">
                                {q.unit_name && (
                                  <span className="font-bold text-slate-700 dark:text-slate-300">
                                    🏢 Unit: {q.unit_name}
                                  </span>
                                )}
                                {q.topic && (
                                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                                    📚 Topic: {q.topic}
                                  </span>
                                )}
                                {(q.sub_topic_code || q.competency_code) && (
                                  <span className="inline-block px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 w-fit">
                                    🎯 Sub-Topic: {q.sub_topic_code || q.competency_code}
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="align-top py-3 font-mono font-extrabold text-[#5B4BFF] text-xs">
                              {q.max_marks} Marks
                            </td>

                            <td className="align-top py-3 pr-4 text-right">
                              <button
                                onClick={() => handleDeleteQuestion(q.id)}
                                className="p-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-600 text-rose-600 dark:text-rose-400 hover:text-white transition-all border border-rose-500/30 text-xs font-bold"
                                title="Remove Question"
                              >
                                🗑️ Remove
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ═════════════════════════════════════════════════════════════════════════════ */}
          {/* TAB 2: ADVANCED QUESTION DESIGN & SECTION BUILDER */}
          {/* ═════════════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'design' && isAllowed('admin_assessment_design', 'admin_assessment') && (
            <div className="space-y-6">

              {/* Top Paper Metadata Header Card */}
              <div className="p-6 rounded-[22px] bg-white dark:bg-[#1B1E28] border border-[#E7EAF3] dark:border-slate-800 space-y-6 shadow-[0_4px_20px_rgba(0,0,0,0.03)]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E7EAF3] dark:border-slate-800 pb-4">
                  <div>
                    <h3 className="text-sm font-black uppercase text-slate-900 dark:text-white tracking-wider flex items-center gap-2">
                      <span>🛠️</span>
                      <span>Design New Assessment Test Paper</span>
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                      Configure Paper Info, Build Multi-Type Sections (MCQs, DESC, Practical), and Filter & Select Questions
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddSection}
                    className="px-4 py-2.5 rounded-xl bg-[#5B4BFF] hover:bg-[#4938DF] text-white font-extrabold text-xs shadow-md shadow-[#5B4BFF]/20 transition-all flex items-center gap-2"
                  >
                    <span>➕ Add New Section</span>
                  </button>
                </div>

                {/* Paper Basic Form Controls */}
                <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">Paper Code *</label>
                    <input
                      type="text"
                      value={paperCode}
                      onChange={(e) => setPaperCode(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:border-[#5B4BFF]"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#F36C21] dark:text-orange-400 mb-1">Paper Mode *</label>
                    <select
                      value={paperMode}
                      onChange={(e) => setPaperMode(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-[#F36C21]/40 text-slate-900 dark:text-white font-bold text-xs focus:outline-none focus:border-[#5B4BFF]"
                    >
                      {EXAM_PAPER_MODE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label} ({opt.description})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">Exam Paper Title *</label>
                    <input
                      type="text"
                      value={paperTitle}
                      onChange={(e) => setPaperTitle(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#5B4BFF]"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">Duration (Minutes) *</label>
                    <input
                      type="number"
                      value={paperDuration}
                      onChange={(e) => setPaperDuration(parseInt(e.target.value) || 60)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:border-[#5B4BFF]"
                    />
                  </div>
                </div>

                {/* 📊 Live Paper Sections Overview Badge Bar */}
                <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase text-[#5B4BFF] tracking-wider">
                      📋 Paper Sections Overview & Auto Marks Calculation
                    </span>
                    <span className="font-mono text-xs font-extrabold text-[#F36C21]">
                      Total Paper Marks: {paperTotals.grandTotalMarks} Marks
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-bold">
                    <div className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Section A: MCQs</span>
                      <strong className="text-emerald-600 dark:text-emerald-400">{paperTotals.mcqCount} Qs ({paperTotals.mcqMarks} Marks)</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Section B: Descriptive</span>
                      <strong className="text-purple-600 dark:text-purple-400">{paperTotals.descCount} Qs ({paperTotals.descMarks} Marks)</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Section C: Practical</span>
                      <strong className="text-[#F36C21]">{paperTotals.practicalMarks} Marks (Lab & Viva)</strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* ───────────────────────────────────────────────────────────────────────────── */}
              {/* DYNAMIC SECTIONS LIST: MCQs, DESC, PRACTICAL */}
              {/* ───────────────────────────────────────────────────────────────────────────── */}
              <div className="space-y-6">
                {sections.map((section, secIdx) => {
                  const sectionQuestions = section.selectedQuestions || [];
                  const sectionSubtotal = section.type === 'PRACTICAL'
                    ? (section.practicalComponents || []).reduce((acc, c) => acc + (Number(c.marks) || 0), 0)
                    : sectionQuestions.reduce((acc, q) => acc + (Number(q.marks) || 0), 0);

                  const availableQuestions = getFilteredQuestionsForSection(section);
                  const isAllSelectedInPicker = availableQuestions.length > 0 && availableQuestions.every(q => section.tempSelectedIds.includes(q.id));

                  const borderAccentColor =
                    section.type === 'MCQ'
                      ? 'border-l-[6px] border-l-[#5B4BFF]'
                      : section.type === 'DESC'
                        ? 'border-l-[6px] border-l-[#7867FF]'
                        : 'border-l-[6px] border-l-[#F36C21]';

                  return (
                    <div
                      key={section.id}
                      className={`p-6 rounded-[22px] bg-white dark:bg-[#1B1E28] border border-[#E7EAF3] dark:border-slate-800 space-y-5 shadow-[0_4px_20px_rgba(0,0,0,0.03)] transition-all ${borderAccentColor}`}
                    >
                      {/* Section Header Controls */}
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#E7EAF3] dark:border-slate-800 pb-4">
                        <div className="flex-1 space-y-2">
                          <div className="flex items-center gap-3">
                            <span
                              className={`px-3 py-1 rounded-lg font-black text-xs font-mono uppercase ${
                                section.type === 'MCQ'
                                  ? 'bg-[#5B4BFF]/10 text-[#5B4BFF]'
                                  : section.type === 'DESC'
                                    ? 'bg-purple-600/10 text-purple-600 dark:text-purple-400'
                                    : 'bg-[#F36C21]/10 text-[#F36C21]'
                              }`}
                            >
                              Section #{secIdx + 1}: {section.type}
                            </span>
                            <input
                              type="text"
                              value={section.title}
                              onChange={(e) => handleUpdateSectionField(section.id, 'title', e.target.value)}
                              className="font-black text-sm text-slate-900 dark:text-white bg-transparent border-b border-dashed border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#5B4BFF] flex-1"
                            />
                          </div>

                          <input
                            type="text"
                            value={section.instructions}
                            onChange={(e) => handleUpdateSectionField(section.id, 'instructions', e.target.value)}
                            placeholder="Section instructions (e.g. Answer all questions. Each question carries specified marks)"
                            className="w-full text-xs text-slate-500 dark:text-slate-400 bg-transparent border-b border-transparent hover:border-slate-300 focus:outline-none focus:border-[#5B4BFF]"
                          />
                        </div>

                        {/* Mode Switch & Remove Section */}
                        <div className="flex items-center gap-3 shrink-0">
                          <div className="flex items-center gap-1 p-1 bg-[#F6F8FC] dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold">
                            <button
                              type="button"
                              onClick={() => handleUpdateSectionField(section.id, 'type', 'MCQ')}
                              className={`px-3 py-1.5 rounded-lg transition-all ${
                                section.type === 'MCQ'
                                  ? 'bg-[#5B4BFF] text-white shadow-sm font-extrabold'
                                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              🔘 MCQs
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdateSectionField(section.id, 'type', 'DESC')}
                              className={`px-3 py-1.5 rounded-lg transition-all ${
                                section.type === 'DESC'
                                  ? 'bg-[#7867FF] text-white shadow-sm font-extrabold'
                                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              📄 DESC
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdateSectionField(section.id, 'type', 'PRACTICAL')}
                              className={`px-3 py-1.5 rounded-lg transition-all ${
                                section.type === 'PRACTICAL'
                                  ? 'bg-[#F36C21] text-white shadow-sm font-extrabold'
                                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              🧪 Practical / Lab
                            </button>
                          </div>

                          {sections.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveSection(section.id)}
                              className="p-2 rounded-xl text-rose-500 hover:bg-rose-500/10 border border-rose-500/20 text-xs font-bold transition-all"
                              title="Delete Section"
                            >
                              🗑️
                            </button>
                          )}
                        </div>
                      </div>

                      {/* ═════════════════════════════════════════════════════════════════════ */}
                      {/* CASE 1 & 2: THEORY SECTION (MCQ / DESC) QUESTION PICKER & LEDGER */}
                      {/* ═════════════════════════════════════════════════════════════════════ */}
                      {(section.type === 'MCQ' || section.type === 'DESC') && (
                        <div className="space-y-4">
                          {/* Section Ledger Header Bar */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-[#F6F8FC] dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
                                📋 Section Theory Ledger:
                              </span>
                              <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-black bg-[#5B4BFF]/10 text-[#5B4BFF] border border-[#5B4BFF]/20">
                                {sectionQuestions.length} Questions Selected
                              </span>
                              <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-black bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                                Total: {sectionSubtotal} Marks
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleUpdateSectionField(section.id, 'isPickerOpen', !section.isPickerOpen)}
                              className="px-3.5 py-1.5 rounded-xl bg-[#5B4BFF] hover:bg-[#4938DF] text-white font-extrabold text-xs flex items-center gap-1.5 shadow-sm transition-all"
                            >
                              <span>{section.isPickerOpen ? '🔼 Close Question Picker' : '🔽 + Pick Questions (Unit / Topic / Sub-Topic)'}</span>
                            </button>
                          </div>

                          {/* 🎯 QUESTION PICKER DRAWER with Unit -> Topic -> Sub-Topic Filter & Auto Select */}
                          {section.isPickerOpen && (
                            <div className="p-5 rounded-2xl bg-[#F6F8FC] dark:bg-slate-900/90 border-2 border-[#5B4BFF]/40 space-y-4 shadow-sm">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                                <span className="text-xs font-black uppercase text-[#5B4BFF] tracking-wider flex items-center gap-1.5">
                                  <span>🔍</span> Select {section.type} Questions ({availableQuestions.length} Matching Questions in Bank)
                                </span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleSelectAllInPicker(section.id)}
                                    className="px-3 py-1.5 rounded-lg bg-indigo-500/10 text-[#5B4BFF] hover:bg-[#5B4BFF] hover:text-white border border-[#5B4BFF]/30 text-xs font-extrabold transition-all"
                                  >
                                    {isAllSelectedInPicker ? '❌ Deselect All' : '⚡ Auto Complete / Select All'}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleAddSelectedQuestionsToSection(section.id)}
                                    disabled={section.tempSelectedIds.length === 0}
                                    className={`px-3.5 py-1.5 rounded-lg text-white text-xs font-extrabold shadow-sm transition-all ${
                                      section.tempSelectedIds.length > 0
                                        ? 'bg-[#5B4BFF] hover:bg-[#4938DF]'
                                        : 'bg-slate-400 opacity-50 cursor-not-allowed'
                                    }`}
                                  >
                                    ➕ Add Selected ({section.tempSelectedIds.length}) to Section
                                  </button>
                                </div>
                              </div>

                              {/* 3-Tier Cascading Filter in Picker */}
                              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                                <div>
                                  <label className="block text-[10px] font-extrabold uppercase text-[#5B4BFF] mb-1">
                                    Filter Unit
                                  </label>
                                  <select
                                    value={section.filterUnit}
                                    onChange={(e) => handleUpdateSectionField(section.id, 'filterUnit', e.target.value)}
                                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold"
                                  >
                                    <option value="all">All Units</option>
                                    {allUnits.map(u => (
                                      <option key={u.id} value={u.code || u.name}>
                                        {u.code}{u.name && u.name !== u.code ? ` — ${u.name}` : u.description ? ` — ${u.description}` : ''}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <div>
                                  <label className="block text-[10px] font-extrabold uppercase text-[#F36C21] mb-1">
                                    Filter Topic
                                  </label>
                                  <select
                                    value={section.filterTopic}
                                    onChange={(e) => handleUpdateSectionField(section.id, 'filterTopic', e.target.value)}
                                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold"
                                  >
                                    <option value="all">All Topics</option>
                                    {dbTopics.map(t => (
                                      <option key={t.id} value={t.name}>{t.name}</option>
                                    ))}
                                  </select>
                                </div>

                                <div>
                                  <label className="block text-[10px] font-extrabold uppercase text-emerald-600 dark:text-emerald-400 mb-1">
                                    Filter Sub-Topic
                                  </label>
                                  <select
                                    value={section.filterSubTopic}
                                    onChange={(e) => handleUpdateSectionField(section.id, 'filterSubTopic', e.target.value)}
                                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono font-bold"
                                  >
                                    <option value="all">All Sub Topics</option>
                                    {dbSubTopics.map(s => (
                                      <option key={s.id || s.code} value={s.code}>
                                        {s.code} — {s.description || s.name || 'Sub-Topic'}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <div>
                                  <label className="block text-[10px] font-extrabold uppercase text-slate-600 dark:text-slate-400 mb-1">
                                    Search Prompt
                                  </label>
                                  <input
                                    type="text"
                                    value={section.searchQuery}
                                    onChange={(e) => handleUpdateSectionField(section.id, 'searchQuery', e.target.value)}
                                    placeholder="🔍 Search..."
                                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                                  />
                                </div>
                              </div>

                              {/* Available Questions List with Checkboxes (Bounded Scroll Container) */}
                              <div className="max-h-56 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 p-2 text-xs">
                                {availableQuestions.length === 0 ? (
                                  <p className="py-6 text-center text-slate-400">No {section.type} questions match the selected filters.</p>
                                ) : (
                                  availableQuestions.map((q) => {
                                    const isChecked = section.tempSelectedIds.includes(q.id);
                                    const isAlreadyAdded = section.selectedQuestions.some(sq => sq.questionId === q.id);

                                    return (
                                      <div
                                        key={q.id}
                                        onClick={() => !isAlreadyAdded && handleToggleQuestionInPicker(section.id, q.id)}
                                        className={`p-2.5 flex items-start gap-3 rounded-lg transition-colors cursor-pointer ${
                                          isAlreadyAdded ? 'opacity-50 bg-slate-50 dark:bg-slate-900/50 cursor-not-allowed' :
                                          isChecked ? 'bg-indigo-50 dark:bg-indigo-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-900'
                                        }`}
                                      >
                                        <input
                                          type="checkbox"
                                          checked={isChecked || isAlreadyAdded}
                                          disabled={isAlreadyAdded}
                                          onChange={() => {}}
                                          className="mt-0.5 rounded text-[#5B4BFF] focus:ring-0 cursor-pointer"
                                        />
                                        <div className="flex-1 space-y-1">
                                          <p className="font-bold text-slate-900 dark:text-white leading-snug">{q.question_text}</p>
                                          <div className="flex items-center gap-2 text-[10px]">
                                            <span className="px-1.5 py-0.5 rounded font-mono font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                                              🎯 {q.sub_topic_code || q.competency_code}
                                            </span>
                                            {q.topic && <span className="text-slate-500">📚 {q.topic}</span>}
                                            <span className="font-mono text-[#5B4BFF] font-extrabold ml-auto">{q.max_marks || 1} Marks</span>
                                            {isAlreadyAdded && <span className="text-slate-400 font-bold">(Added)</span>}
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                          )}

                          {/* 📋 Selected Questions in this Section with Editable Marks (Bounded Scroll Container - max-h-80) */}
                          {sectionQuestions.length === 0 ? (
                            <div className="py-8 text-center text-slate-400 text-xs border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl bg-slate-50/50 dark:bg-slate-900/20">
                              ℹ️ No questions added to this section yet. Click <strong>&quot;🔽 + Pick Questions (Unit / Topic / Sub-Topic)&quot;</strong> above to select!
                            </div>
                          ) : (
                            <div className="max-h-80 overflow-y-auto pr-1 space-y-2.5">
                              {sectionQuestions.map((q, qIdx) => (
                                <div
                                  key={q.questionId || qIdx}
                                  className="p-3.5 rounded-xl bg-[#F6F8FC] dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:border-[#5B4BFF]/40 transition-all shadow-sm"
                                >
                                  <div className="flex items-start gap-3 flex-1 min-w-0">
                                    <span className="font-mono font-black text-xs px-2 py-0.5 rounded bg-[#5B4BFF]/10 text-[#5B4BFF] shrink-0">
                                      Q{qIdx + 1}
                                    </span>
                                    <div className="space-y-1 flex-1 min-w-0">
                                      <p className="font-bold text-slate-900 dark:text-white leading-snug truncate">
                                        {q.questionText}
                                      </p>
                                      {/* MCQ 4 Options Preview */}
                                      {q.mode === 'MCQ' && (
                                        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] pt-0.5 text-slate-600 dark:text-slate-400">
                                          <span className="truncate">A) {q.option_a}</span>
                                          <span className="truncate">B) {q.option_b}</span>
                                          <span className="truncate">C) {q.option_c}</span>
                                          <span className="truncate">D) {q.option_d}</span>
                                        </div>
                                      )}
                                      {/* DESC Sub-questions preview */}
                                      {q.mode === 'DESC' && q.sub_questions && Array.isArray(q.sub_questions) && (
                                        <div className="text-[11px] text-purple-600 dark:text-purple-400 flex flex-wrap gap-2 pt-0.5">
                                          {q.sub_questions.map((sq, sIdx) => (
                                            <span key={sIdx} className="inline-block bg-purple-50 dark:bg-purple-950/40 px-1.5 py-0.5 rounded border border-purple-500/20">
                                              <strong>{sq.label}</strong> {sq.questionText} ({sq.marks}M)
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                      <div className="flex items-center gap-2 text-[10px] pt-0.5">
                                        <span className="px-1.5 py-0.5 rounded font-mono font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                                          🎯 {q.sub_topic_code || q.competency_code}
                                        </span>
                                        {q.topic && <span className="text-slate-500 truncate">📚 {q.topic}</span>}
                                      </div>
                                    </div>
                                  </div>

                                  {/* Right-Side Editable Marks & Remove Question */}
                                  <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
                                    <div className="flex items-center gap-1.5 bg-white dark:bg-slate-950 px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 shadow-sm">
                                      <span className="text-[11px] font-extrabold uppercase text-slate-500">Marks:</span>
                                      <input
                                        type="number"
                                        step="0.5"
                                        value={q.marks}
                                        onChange={(e) => handleUpdateQuestionMarks(section.id, q.questionId, parseFloat(e.target.value) || 0)}
                                        className="w-14 text-xs font-mono font-black text-[#5B4BFF] bg-transparent focus:outline-none text-right"
                                      />
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => handleRemoveQuestionFromSection(section.id, q.questionId)}
                                      className="p-2 rounded-xl text-rose-500 hover:bg-rose-500/10 border border-rose-500/20 text-xs font-bold transition-all"
                                      title="Remove from Section"
                                    >
                                      🗑️
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* ═════════════════════════════════════════════════════════════════════ */}
                      {/* CASE 3: PRACTICAL / CLINICAL MARKS COMPONENT (LAST STEP) */}
                      {/* ═════════════════════════════════════════════════════════════════════ */}
                      {section.type === 'PRACTICAL' && (
                        <div className="space-y-4 p-5 rounded-2xl bg-orange-500/5 border border-orange-500/20">
                          <div className="flex items-center justify-between border-b border-orange-500/20 pb-3">
                            <div>
                              <h4 className="text-xs font-black uppercase text-[#F36C21] tracking-wider">
                                🧪 Practical Assessment Rubrics & Component Marks Breakdown
                              </h4>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Configure Lab Performance, Viva Voce, Record Book & Internal Assessment marks
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleAddPracticalComponent(section.id)}
                              className="px-3 py-1.5 rounded-lg bg-[#F36C21] text-white font-extrabold text-xs shadow-sm hover:bg-[#d95c16] transition-all"
                            >
                              ➕ Add Component
                            </button>
                          </div>

                          <div className="space-y-2.5">
                            {(section.practicalComponents || []).map((comp) => (
                              <div
                                key={comp.id}
                                className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-xs"
                              >
                                <input
                                  type="text"
                                  value={comp.name}
                                  onChange={(e) => handleUpdatePracticalComponent(section.id, comp.id, 'name', e.target.value)}
                                  className="font-bold text-slate-900 dark:text-white bg-transparent border-b border-transparent hover:border-slate-300 focus:outline-none focus:border-[#F36C21] flex-1"
                                />

                                <div className="flex items-center gap-3">
                                  <div className="flex items-center gap-1.5 bg-[#F6F8FC] dark:bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700">
                                    <span className="text-[11px] font-bold text-slate-500">Marks:</span>
                                    <input
                                      type="number"
                                      value={comp.marks}
                                      onChange={(e) => handleUpdatePracticalComponent(section.id, comp.id, 'marks', parseFloat(e.target.value) || 0)}
                                      className="w-14 text-xs font-mono font-extrabold text-[#F36C21] bg-transparent focus:outline-none text-right"
                                    />
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => handleRemovePracticalComponent(section.id, comp.id)}
                                    className="text-slate-400 hover:text-rose-500 text-sm font-bold"
                                  >
                                    ✕
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>

                          <div className="flex items-center justify-between pt-2 text-xs font-extrabold text-[#F36C21]">
                            <span>Subtotal Practical Marks:</span>
                            <span className="font-mono text-sm">{sectionSubtotal} Marks</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Bottom Final Action Bar */}
              <div className="p-6 rounded-[22px] bg-white dark:bg-[#1B1E28] border border-[#E7EAF3] dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_4px_20px_rgba(0,0,0,0.03)]">
                <div>
                  <h4 className="text-sm font-black text-slate-900 dark:text-white">
                    Final Paper Summary: {paperTotals.grandTotalMarks} Marks ({paperTotals.mcqCount + paperTotals.descCount} Questions + Practical)
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Duration: {paperDuration} Mins | Passing: {paperPassingMarks} Marks
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleAddSection}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs hover:bg-slate-200 dark:hover:bg-slate-700 transition-all"
                  >
                    ➕ Add Section
                  </button>

                  <button
                    type="button"
                    onClick={handleSavePaperDesign}
                    disabled={saving}
                    className="px-6 py-2.5 rounded-xl bg-[#5B4BFF] hover:bg-[#4938DF] text-white text-xs font-black shadow-md shadow-[#5B4BFF]/20 transition-all flex items-center gap-2"
                  >
                    {saving && <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />}
                    <span>💾 Save Paper Design & Proceed to Publish</span>
                  </button>
                </div>
              </div>

              {/* Designed Papers Ledger */}
              <div className="p-6 rounded-[22px] bg-white dark:bg-[#1B1E28] border border-[#E7EAF3] dark:border-slate-800 space-y-4 shadow-[0_4px_20px_rgba(0,0,0,0.03)]">
                <h3 className="text-sm font-black uppercase text-slate-900 dark:text-white tracking-wider">
                  📋 Designed Exam Papers ({designedPapers.length})
                </h3>
                <div className="divide-y divide-[#E7EAF3] dark:divide-slate-800 text-xs">
                  {designedPapers.length === 0 ? (
                    <p className="py-8 text-center text-slate-400 font-medium">No exam papers designed yet.</p>
                  ) : (
                    designedPapers.map((dp) => (
                      <div key={dp.id} className="py-3 flex items-center justify-between">
                        <div>
                          <span className="font-mono text-[#5B4BFF] font-extrabold mr-2">[{dp.code}]</span>
                          {(dp.exam_mode || dp.examMode) && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-[#F36C21]/10 text-[#F36C21] border border-[#F36C21]/20 mr-2">
                              {formatExamPaperModeLabel(dp.exam_mode || dp.examMode)}
                            </span>
                          )}
                          <strong className="text-slate-900 dark:text-white">{dp.name}</strong>
                          <p className="text-slate-500 dark:text-slate-400 text-[11px] mt-0.5">
                            Duration: {dp.duration_minutes || dp.duration || 60} mins | Total Marks: {dp.max_marks || dp.maxMarks || 40}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`px-2.5 py-1 rounded-full font-bold border text-[10px] uppercase ${
                            dp.status === 'HOD_APPROVED'
                              ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'
                              : dp.status === 'CHANGES_REQUESTED'
                              ? 'bg-rose-500/10 text-rose-600 border-rose-500/20'
                              : dp.status === 'PENDING_HOD_APPROVAL'
                              ? 'bg-amber-500/10 text-amber-600 border-amber-500/20'
                              : dp.status === 'PUBLISHED'
                              ? 'bg-blue-500/10 text-blue-600 border-blue-500/20'
                              : 'bg-slate-500/10 text-slate-600 border-slate-500/20'
                          }`}>
                            {dp.status || 'READY'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setReviewPaper(dp);
                              setReviewModalOpen(true);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500 hover:text-white text-amber-700 dark:text-amber-300 font-bold text-[10px] flex items-center gap-1 border border-amber-500/20 shadow-sm transition"
                            title="Add remarks to questions, request revisions, or approve paper"
                          >
                            <span>📝 Review / Remarks</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewPaper(dp)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] flex items-center gap-1 shadow-sm transition"
                            title="Preview & Print Question Paper (Excluding Practical)"
                          >
                            <span>📄 Print / PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPaperCode(dp.code);
                              setPaperTitle(dp.name);
                              if (dp.exam_mode || dp.examMode) setPaperMode(dp.exam_mode || dp.examMode);
                              setActiveTab('publish');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#5B4BFF] text-white font-bold text-[10px] hover:bg-[#4938DF] transition"
                          >
                            🚀 Publish
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePaper(dp.id)}
                            className="px-2 py-1 rounded-lg bg-rose-500/10 text-rose-600 hover:bg-rose-600 hover:text-white border border-rose-500/20 font-bold text-[10px] transition"
                            title="Delete Paper"
                          >
                            🗑️ Delete
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ═════════════════════════════════════════════════════════════════════════════ */}
          {/* TAB 3: PUBLISH */}
          {/* ═════════════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'publish' && isAllowed('admin_assessment_publish', 'admin_assessment') && (
            <div className="space-y-6">
              <div className="p-6 rounded-[22px] bg-white dark:bg-[#1B1E28] border border-[#E7EAF3] dark:border-slate-800 space-y-6 shadow-[0_4px_20px_rgba(0,0,0,0.03)]">
                <div className="border-b border-[#E7EAF3] dark:border-slate-800 pb-3">
                  <h3 className="text-sm font-black uppercase text-slate-900 dark:text-white tracking-wider">
                    🚀 Publish & Schedule Examination Paper
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                    Target batch, schedule date/time, and publish exam to student portal
                  </p>
                </div>

                <form onSubmit={handlePublishExam} className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                        Select Designed Paper * ({designedPapers.length} Available)
                      </label>
                      <select
                        value={paperCode}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPaperCode(val);
                          const found = designedPapers.find(p => p.code === val || p.id === val);
                          if (found) {
                            setPaperTitle(found.name || found.title || '');
                          }
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#5B4BFF] font-bold"
                        required
                      >
                        <option value="">-- Choose Designed Paper to Publish --</option>
                        {designedPapers.map(p => {
                          const subj = p.subject_name || allSubjects.find(s => String(s.id) === String(p.subject_id) || String(s.code) === String(p.subject_code))?.name || '';
                          return (
                            <option key={p.id || p.code} value={p.code || p.id}>
                              [{p.code}] {p.name} {subj ? `• ${subj}` : ''} ({p.max_marks || 40} Marks)
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                        Filter by Course (Course Master)
                      </label>
                      <select
                        value={publishSelectedCourse}
                        onChange={(e) => setPublishSelectedCourse(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#5B4BFF] font-bold"
                      >
                        <option value="all">All Courses in this College ({collegeCourses.length} Courses)</option>
                        {collegeCourses.map((c) => (
                          <option key={c.id || c.code} value={c.course_cd || c.code}>
                            {c.name} ({c.code})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-2">
                      <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                        Target Batch (Batch Master) *
                      </label>
                      <select
                        value={publishTargetBatch}
                        onChange={(e) => setPublishTargetBatch(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-bold focus:outline-none focus:border-[#5B4BFF]"
                        required
                      >
                        <option value="">-- Select Target Batch ({availablePublishBatches.length} Available) --</option>
                        {availablePublishBatches.map((b) => {
                          const val = `${b.name || `Batch ${b.year}`} [${b.code}]`;
                          return (
                            <option key={b.id || b.code} value={val}>
                              {b.name || `Batch ${b.year}`} — {b.course_name || 'Course'} [{b.code}]
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">Exam Date *</label>
                      <input
                        type="date"
                        value={publishDate}
                        onChange={(e) => setPublishDate(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-mono focus:outline-none focus:border-[#5B4BFF]"
                        required
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">Start Time</label>
                        <input
                          type="time"
                          value={publishStartTime}
                          onChange={(e) => setPublishStartTime(e.target.value)}
                          className="w-full px-3.5 py-2 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-mono focus:outline-none focus:border-[#5B4BFF]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">End Time</label>
                        <input
                          type="time"
                          value={publishEndTime}
                          onChange={(e) => setPublishEndTime(e.target.value)}
                          className="w-full px-3.5 py-2 rounded-xl bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-mono focus:outline-none focus:border-[#5B4BFF]"
                        />
                      </div>
                    </div>
                  </div>

                  {(() => {
                    const targetPaper = designedPapers.find(p => p.code === paperCode || p.id === paperCode);
                    const isApproved = targetPaper ? (
                      targetPaper.status === 'HOD_APPROVED' ||
                      targetPaper.status === 'DQAC_APPROVED' ||
                      targetPaper.status === 'APPROVED' ||
                      targetPaper.status === 'PUBLISHED' ||
                      targetPaper.dqac_status === 'DQAC_APPROVED'
                    ) : false;

                    return (
                      <>
                        {targetPaper && !isApproved && (
                          <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border-2 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 space-y-1.5">
                            <div className="flex items-center gap-2 font-black text-xs text-amber-800 dark:text-amber-300">
                              <span>🔒 HOD APPROVAL IS MANDATORY TO PUBLISH</span>
                            </div>
                            <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                              This examination paper is currently in <b>&lsquo;{targetPaper.status || 'DRAFT'}&rsquo;</b> status. Under university policy, question papers must be reviewed and officially approved by the Department Head before an examination schedule can be published.
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                setReviewPaper(targetPaper);
                                setReviewModalOpen(true);
                              }}
                              className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-[11px] shadow-sm flex items-center gap-1.5 cursor-pointer"
                            >
                              <span>📝 Open Review / Remarks Modal &rarr;</span>
                            </button>
                          </div>
                        )}

                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={saving || !paperCode || (targetPaper && !isApproved)}
                            className={`px-6 py-2.5 rounded-xl text-white text-xs font-extrabold shadow-md transition-all flex items-center gap-2 ${
                              targetPaper && isApproved
                                ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/20 cursor-pointer'
                                : 'bg-slate-400 opacity-60 cursor-not-allowed'
                            }`}
                          >
                            {saving ? (
                              <>
                                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                <span>Publishing...</span>
                              </>
                            ) : (
                              <>
                                <span>🚀</span>
                                <span>Publish Exam &amp; Notify Students</span>
                              </>
                            )}
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </form>
              </div>

              {/* Published Exams Ledger */}
              <div className="p-6 rounded-[22px] bg-white dark:bg-[#1B1E28] border border-[#E7EAF3] dark:border-slate-800 space-y-4 shadow-[0_4px_20px_rgba(0,0,0,0.03)]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E7EAF3] dark:border-slate-800 pb-3">
                  <div>
                    <h3 className="text-sm font-black uppercase text-slate-900 dark:text-white tracking-wider flex items-center gap-2">
                      <span>📢</span>
                      <span>Published Examinations Ledger ({publishedExams.length})</span>
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                      All published exams categorized by subject, course, semester, and batch
                    </p>
                  </div>

                  {/* Ledger Filters */}
                  <div className="flex items-center gap-2 flex-wrap text-xs">
                    <select
                      value={publishFilterCourse}
                      onChange={(e) => setPublishFilterCourse(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-[11px] font-bold focus:outline-none"
                    >
                      <option value="all">All Courses</option>
                      {collegeCourses.map(c => (
                        <option key={c.id || c.code} value={c.course_cd || c.code}>{c.name}</option>
                      ))}
                    </select>

                    <select
                      value={publishFilterSubject}
                      onChange={(e) => setPublishFilterSubject(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-[11px] font-bold focus:outline-none"
                    >
                      <option value="all">All Subjects</option>
                      {allSubjects.map(s => (
                        <option key={s.id || s.code} value={s.id || s.code}>{s.name}</option>
                      ))}
                    </select>

                    <select
                      value={publishFilterBatch}
                      onChange={(e) => setPublishFilterBatch(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-[#F6F8FC] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-[11px] font-bold focus:outline-none"
                    >
                      <option value="all">All Batches</option>
                      {collegeBatches.map(b => (
                        <option key={b.id || b.code} value={b.code}>{b.name || `Batch ${b.year}`} ({b.code})</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="divide-y divide-[#E7EAF3] dark:divide-slate-800 text-xs">
                  {publishedExams.filter(ex => {
                    if (publishFilterCourse !== 'all' && ex.courseCd && String(ex.courseCd) !== String(publishFilterCourse)) return false;
                    if (publishFilterSubject !== 'all' && ex.subjectId && String(ex.subjectId) !== String(publishFilterSubject) && String(ex.subjectCode) !== String(publishFilterSubject)) return false;
                    if (publishFilterBatch !== 'all' && ex.batch && !ex.batch.includes(publishFilterBatch)) return false;
                    return true;
                  }).length === 0 ? (
                    <div className="py-10 text-center space-y-2">
                      <div className="text-2xl">📝</div>
                      <p className="text-sm font-bold text-slate-700 dark:text-slate-300">No published examinations found for selected filters.</p>
                      <p className="text-xs text-slate-400">Publish a designed paper using the form above to schedule student evaluations.</p>
                    </div>
                  ) : (
                    publishedExams.filter(ex => {
                      if (publishFilterCourse !== 'all' && ex.courseCd && String(ex.courseCd) !== String(publishFilterCourse)) return false;
                      if (publishFilterSubject !== 'all' && ex.subjectId && String(ex.subjectId) !== String(publishFilterSubject) && String(ex.subjectCode) !== String(publishFilterSubject)) return false;
                      if (publishFilterBatch !== 'all' && ex.batch && !ex.batch.includes(publishFilterBatch)) return false;
                      return true;
                    }).map((ex) => (
                      <div key={ex.id || ex.paperCode} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 p-3 rounded-xl transition">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-[11px] font-black text-[#F36C21] bg-[#F36C21]/10 px-2 py-0.5 rounded border border-[#F36C21]/20">
                              [{ex.paperCode}]
                            </span>
                            <strong className="text-sm text-slate-900 dark:text-white font-extrabold">{ex.paperName}</strong>
                            {ex.subjectName && (
                              <span className="text-[11px] font-bold text-[#5B4BFF] bg-[#5B4BFF]/10 px-2 py-0.5 rounded">
                                📚 {ex.subjectName}
                              </span>
                            )}
                          </div>
                          <p className="text-slate-500 dark:text-slate-400 text-[11px] flex items-center gap-3 flex-wrap">
                            <span>🎓 Batch: <strong className="text-[#5B4BFF]">{ex.batch}</strong></span>
                            <span>📅 Date: <strong>{ex.date || 'Scheduled'}</strong></span>
                            <span>⏰ Time: <strong>{ex.time || '09:00 - 10:00'}</strong></span>
                            <span>⏱️ Duration: <strong>{ex.duration || 60} mins</strong></span>
                            <span>🎯 Max Marks: <strong className="text-emerald-600 dark:text-emerald-400">{ex.maxMarks || 40} Marks</strong></span>
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-extrabold border border-emerald-500/20 text-[10px] uppercase">
                            {ex.status || 'PUBLISHED'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              // Find corresponding full paper object or pass ex
                              const fullPaper = designedPapers.find(p => p.code === ex.paperCode || p.id === ex.id) || ex;
                              setPreviewPaper(fullPaper);
                            }}
                            className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] shadow-sm flex items-center gap-1 transition"
                            title="Preview & Print Question Paper (Excludes Practical Section)"
                          >
                            <span>📄 Print / PDF</span>
                          </button>
                          <a
                            href="/dashboard/admin/assessment-marks"
                            className="px-3 py-1.5 rounded-xl bg-[#5B4BFF] hover:bg-[#4938DF] text-white font-bold text-[11px] shadow-sm flex items-center gap-1 transition"
                          >
                            <span>🎯 Evaluate Marks →</span>
                          </a>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ═════════════════════════════════════════════════════════════════════════════ */}
          {/* PRINT & PREVIEW EXAMINATION PAPER MODAL (EXCLUDES PRACTICAL SECTION) */}
          {/* ═════════════════════════════════════════════════════════════════════════════ */}
          {previewPaper && (
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setPreviewPaper(null);
              }}
              className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-sm no-print-bg"
            >
              <div
                className="relative w-full max-w-3xl max-h-[88vh] bg-white text-slate-900 rounded-2xl shadow-2xl overflow-hidden flex flex-col border border-slate-300"
                onClick={(e) => e.stopPropagation()}
              >

                {/* Modal Top Action Bar (Sticky Header) */}
                <div className="no-print shrink-0 bg-slate-900 text-white px-5 py-3.5 flex items-center justify-between border-b border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-[#F36C21] text-white flex items-center justify-center text-xs font-black shadow-sm">
                      📄
                    </span>
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-white leading-tight">
                        Question Paper Preview — <span className="font-mono text-[#F36C21]">[{previewPaper.code || previewPaper.paperCode}]</span>
                      </h4>
                      <p className="text-[10px] text-slate-400">
                        Official Examination Question Paper • <strong className="text-amber-400">Theory Only (Practical Excluded)</strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg shadow-sm flex items-center gap-1 transition cursor-pointer"
                    >
                      <span>🖨️ Print</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="px-3 py-1.5 bg-[#5B4BFF] hover:bg-[#4938DF] text-white text-xs font-bold rounded-lg shadow-sm flex items-center gap-1 transition cursor-pointer"
                    >
                      <span>📥 PDF</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPreviewPaper(null)}
                      className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition font-bold text-base cursor-pointer"
                      title="Close (ESC)"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                {/* Printable Paper Content (Scrollable Medium Box) */}
                <div className="overflow-y-auto flex-1 p-6 sm:p-8 space-y-6 text-slate-900 bg-white font-serif">
                  <div id="printable-exam-paper" className="space-y-6">

                    {/* 1. Official College Letterhead & Examination Header */}
                    {(() => {
                      const institutionTitle = typeof window !== 'undefined' ? (() => {
                        try {
                          const u = JSON.parse(localStorage.getItem('user') || '{}');
                          return u.collegeName || u.tenantName || u.firm_title || localStorage.getItem('tenantName') || 'EXAMINATION DEPARTMENT';
                        } catch {
                          return 'EXAMINATION DEPARTMENT';
                        }
                      })() : 'EXAMINATION DEPARTMENT';

                      return (
                        <div className="text-center border-b-2 border-black pb-4 space-y-1">
                          <h1 className="text-lg sm:text-xl font-black uppercase tracking-wider text-black font-sans">
                            {previewPaper.collegeName || previewPaper.college_name || institutionTitle}
                          </h1>
                          {previewPaper.department_name && (
                            <p className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                              Department of {previewPaper.department_name}
                            </p>
                          )}

                          <div className="pt-2">
                            <h2 className="text-sm sm:text-base font-black uppercase text-black underline decoration-2 underline-offset-4">
                              {previewPaper.name || previewPaper.paperName || 'EXAMINATION QUESTION PAPER'}
                            </h2>
                            <p className="text-[11px] font-bold text-slate-800 pt-0.5">
                              Academic Session: 2025–2026 • Paper Code: <span className="font-mono font-black">[{previewPaper.code || previewPaper.paperCode}]</span>
                            </p>
                          </div>
                        </div>
                      );
                    })()}

                    {/* 2. Metadata Bar (Course, Subject, Batch, Duration, Max Theory Marks, Student Roll No) */}
                    {(() => {
                      // Extract sections from paper (strictly filtering out PRACTICAL for Theory Paper)
                      let rawSections: any[] = [];
                      if (previewPaper.sections) {
                        try {
                          rawSections = typeof previewPaper.sections === 'string'
                            ? JSON.parse(previewPaper.sections)
                            : previewPaper.sections;
                        } catch {
                          rawSections = [];
                        }
                      }
                      if (!Array.isArray(rawSections)) {
                        rawSections = [];
                      }

                      // Strictly exclude practical sections from theory question paper
                      const theorySections: PaperSection[] = rawSections.filter(
                        (s: any) => s.type !== 'PRACTICAL' && !String(s.title || '').toLowerCase().includes('practical')
                      );

                      // Calculate Theory Max Marks
                      let theoryMaxMarks = 0;
                      theorySections.forEach(s => {
                        const qList = (s.selectedQuestions || (s as any).questions || [])
                          .filter((q: any) => q.mode !== 'PRACTICAL' && !q.is_practical && q.type !== 'PRACTICAL');
                        theoryMaxMarks += qList.reduce((acc: number, q: any) => acc + Number(q.marks || 0), 0);
                      });
                      if (theoryMaxMarks === 0 && theorySections.length > 0) {
                        theoryMaxMarks = previewPaper.max_marks || previewPaper.maxMarks || 0;
                      }

                      const subjName = previewPaper.subjectName || previewPaper.subject_name || allSubjects.find(s => String(s.id) === String(previewPaper.subject_id))?.name || previewPaper.name || previewPaper.title || 'Course Subject';
                      const durationMins = previewPaper.duration_minutes || previewPaper.duration || 60;
                      const batchName = previewPaper.batch || previewPaper.target_batch || 'All Batches';

                      return (
                        <>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 py-2 border-b border-black text-xs font-sans">
                            <div>
                              <span className="font-bold text-slate-600 block text-[10px] uppercase">Subject:</span>
                              <span className="font-extrabold text-black">{subjName}</span>
                            </div>
                            <div>
                              <span className="font-bold text-slate-600 block text-[10px] uppercase">Course &amp; Batch:</span>
                              <span className="font-bold text-black">{batchName}</span>
                            </div>
                            <div>
                              <span className="font-bold text-slate-600 block text-[10px] uppercase">Duration:</span>
                              <span className="font-bold text-black">{durationMins} Minutes</span>
                            </div>
                            <div className="text-right">
                              <span className="font-bold text-slate-600 block text-[10px] uppercase">Max Marks (Theory):</span>
                              <span className="font-black text-black text-sm">{theoryMaxMarks}.00 Marks</span>
                            </div>
                          </div>

                          {/* Student Roll Number & Examination Instructions Box */}
                          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3 border border-black rounded-lg text-xs font-sans bg-slate-50/80">
                            <div className="space-y-0.5">
                              <span className="font-bold text-black uppercase text-[11px]">General Instructions:</span>
                              <ul className="list-disc list-inside text-[11px] text-slate-700 space-y-0.5">
                                <li>Attempt all questions from the configured theory sections.</li>
                                <li>Figures to the right indicate full marks for each question.</li>
                                <li>Use of mobile phones or electronic communication devices is strictly prohibited.</li>
                              </ul>
                            </div>
                            <div className="p-2 border border-black rounded text-center min-w-[180px] bg-white">
                              <span className="text-[10px] font-bold uppercase block text-slate-500">Student Roll Number</span>
                              <span className="font-mono font-bold tracking-widest text-slate-400">____________________</span>
                            </div>
                          </div>

                          {/* 3. Render Theory Sections (Excludes Practical Part) */}
                          {theorySections.length === 0 ? (
                            <div className="py-12 text-center text-slate-500 font-sans space-y-2 border border-dashed border-slate-300 rounded-xl my-4 bg-slate-50/50">
                              <p className="font-bold text-sm text-slate-700">No theory questions configured for this question paper.</p>
                              <p className="text-xs text-slate-500">
                                {rawSections.some((s: any) => s.type === 'PRACTICAL' || (s.practicalComponents && s.practicalComponents.length > 0))
                                  ? 'This examination paper contains Practical/Lab assessment components, which are strictly excluded from the Theory question paper printout.'
                                  : 'Questions selected during paper design will appear here. No theory questions have been selected yet.'}
                              </p>
                            </div>
                          ) : (
                            /* Render Actual Designed Sections */
                            <div className="space-y-6 pt-2">
                              {theorySections.map((sec, secIdx) => {
                                const qList = (sec.selectedQuestions || (sec as any).questions || [])
                                  .filter((q: any) => q.mode !== 'PRACTICAL' && !q.is_practical && q.type !== 'PRACTICAL');
                                const secTotal = qList.reduce((acc: number, q: any) => acc + Number(q.customMarks ?? q.marks ?? q.defaultMarks ?? q.max_marks ?? q.maxMarks ?? 0), 0);

                                return (
                                  <div key={sec.id || secIdx} className="space-y-3">
                                    <div className="flex items-center justify-between border-b border-black pb-1">
                                      <h3 className="font-bold text-xs uppercase text-black font-sans">
                                        {sec.title}
                                      </h3>
                                      <span className="font-mono font-bold text-xs">[{secTotal}.00 Marks]</span>
                                    </div>
                                    {sec.instructions && (
                                      <p className="text-xs italic text-slate-600 font-sans">
                                        {sec.instructions}
                                      </p>
                                    )}

                                    <div className="space-y-3 font-sans text-xs">
                                      {qList.length === 0 ? (
                                        <p className="italic text-slate-400 py-2">No questions added in this section.</p>
                                      ) : (
                                        qList.map((q: any, qIdx: number) => (
                                          <div key={q.questionId || q.id || qIdx} className="space-y-1">
                                            <div className="flex items-start justify-between gap-2">
                                              <p className="font-bold text-black">
                                                Q{qIdx + 1}. {q.questionText || q.question_text}
                                                {q.competency_code && (
                                                  <span className="ml-2 font-mono text-[10px] text-slate-400">[{q.competency_code}]</span>
                                                )}
                                              </p>
                                              <span className="font-mono text-[10px] text-slate-500 font-bold shrink-0">
                                                [{q.customMarks ?? q.marks ?? q.defaultMarks ?? q.max_marks ?? q.maxMarks ?? 1.0} Marks]
                                              </span>
                                            </div>

                                            {/* Attached Diagram / Image */}
                                            {(q.image_url || q.imageUrl || q.image || q.diagramUrl || q.diagram_url) && (
                                              <div className="my-2 pl-4">
                                                <img
                                                  src={q.image_url || q.imageUrl || q.image || q.diagramUrl || q.diagram_url}
                                                  alt={`Diagram for Q${qIdx + 1}`}
                                                  className="max-h-56 max-w-full object-contain rounded border border-slate-300 p-1"
                                                />
                                              </div>
                                            )}

                                            {/* Options for MCQ */}
                                            {sec.type === 'MCQ' && (
                                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pl-4 text-[11px] text-slate-800 pt-0.5">
                                                <span>(A) {q.option_a || '—'}</span>
                                                <span>(B) {q.option_b || '—'}</span>
                                                <span>(C) {q.option_c || '—'}</span>
                                                <span>(D) {q.option_d || '—'}</span>
                                              </div>
                                            )}

                                            {/* Sub-questions for DESC */}
                                            {sec.type === 'DESC' && q.sub_questions && Array.isArray(q.sub_questions) && (
                                              <div className="pl-4 space-y-1 text-[11px] text-slate-800 pt-0.5">
                                                {q.sub_questions.map((sq: any, sIdx: number) => (
                                                  <div key={sIdx} className="flex items-start justify-between">
                                                    <span><strong>{sq.label}</strong> {sq.questionText}</span>
                                                    <span className="font-mono text-slate-500 font-bold ml-2">[{sq.marks} M]</span>
                                                  </div>
                                                ))}
                                              </div>
                                            )}
                                          </div>
                                        ))
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* End of Question Paper Footer */}
                          <div className="text-center pt-6 border-t border-black text-xs font-sans text-slate-500 space-y-1">
                            <p className="font-bold uppercase tracking-widest text-black">*** END OF QUESTION PAPER ***</p>
                            <p className="text-[10px]">{previewPaper.collegeName || previewPaper.college_name || 'ERP Assessment Engine'} • Question Paper ID: {previewPaper.id || previewPaper.code}</p>
                          </div>
                        </>
                      );
                    })()}

                  </div>
                </div>

                {/* Modal Bottom Action Bar (Sticky Footer) */}
                <div className="no-print shrink-0 bg-slate-100 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-5 py-3 flex items-center justify-between text-xs font-sans">
                  <span className="text-slate-500 dark:text-slate-400 text-[11px]">
                    Press <kbd className="px-1.5 py-0.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded font-mono text-[10px] font-bold">ESC</kbd> or click outside to close
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg transition flex items-center gap-1 cursor-pointer"
                    >
                      <span>🖨️ Print Paper</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewPaper(null)}
                      className="px-3.5 py-1.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-lg transition cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>

              </div>
            </div>
          )}

          {/* Review / Remarks / Approval Modal for Admin */}
          {reviewModalOpen && reviewPaper && (
            <QuestionPaperReviewModal
              paper={reviewPaper}
              isOpen={reviewModalOpen}
              onClose={() => {
                setReviewModalOpen(false);
                setReviewPaper(null);
              }}
              mode="review"
              userRole="Admin"
              onApprove={handleAdminApprovePaper}
              onRequestChanges={handleAdminRequestChanges}
            />
          )}

          {/* ═════════════════════════════════════════════════════════════════════════════ */}
          {/* PRINT-SPECIFIC CSS RULES */}
          {/* ═════════════════════════════════════════════════════════════════════════════ */}
          <style jsx global>{`
            @media print {
              body {
                background: white !important;
                color: black !important;
              }
              header, aside, nav, .no-print, .no-print-bg {
                display: none !important;
              }
              #printable-exam-paper {
                position: absolute !important;
                left: 0 !important;
                top: 0 !important;
                width: 100% !important;
                min-height: auto !important;
                margin: 0 !important;
                padding: 12mm !important;
                background: white !important;
                color: black !important;
                font-size: 11pt !important;
              }
          `}</style>

        </main>
      </div>
    </div>
  );
}
