/**
 * BummptEducation — Production Data Context (Phase 8)
 * 
 * Provides server-authoritative operational & business data to the React UI:
 * - Students (from /api/v1/students)
 * - Staff (from /api/v1/staff)
 * - Schools (from /api/v1/schools)
 * - Classes (from /api/v1/classes)
 * - Admissions (from /api/v1/admissions)
 * - Fees & Structures (from /api/v1/fees/structures)
 * - Payments & Receipts (from /api/v1/payments)
 * - Bursary Awards (from /api/v1/bursary)
 * - Continuous Assessments (from /api/v1/assessments)
 * 
 * All mutations flow directly to authenticated REST endpoints backed by PostgreSQL.
 */

import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { 
  Student, 
  Staff, 
  FeePayment, 
  FeeSchedule, 
  AdmissionApplication, 
  AssessmentScore, 
  ClassLevel, 
  SchoolArm,
  getSchoolArm,
  LessonNote,
  LessonFeedback,
  AffectiveDomain,
  PsychomotorDomain,
  ClassDomainProgress,
  StudentDomainAssessment
} from '../types';
import { useAuth } from './AuthContext';

export type ResourceState = 'IDLE' | 'LOADING' | 'SUCCESS' | 'EMPTY' | 'ERROR';

export interface DataContextStatus {
  students: ResourceState;
  staff: ResourceState;
  schools: ResourceState;
  classes: ResourceState;
  payments: ResourceState;
  feeSchedules: ResourceState;
  admissions: ResourceState;
  assessments: ResourceState;
  bursaries: ResourceState;
  lessonNotes: ResourceState;
}

export interface DbClass {
  id: string;
  school_id: string;
  level: ClassLevel;
  arm: SchoolArm;
  name: string;
  category: string;
  classroom_block?: string;
  capacity?: number;
}

export interface DbSchool {
  id: string;
  organization_id?: string;
  name: string;
  code: string;
  school_type: string;
  lga: string;
  address?: string;
  state?: string;
  status: string;
}

interface DataContextType {
  // Authoritative State
  students: Student[];
  staff: Staff[];
  schools: DbSchool[];
  classes: DbClass[];
  payments: FeePayment[];
  feeSchedules: FeeSchedule[];
  admissions: AdmissionApplication[];
  assessments: AssessmentScore[];
  bursaries: any[];
  
  // Status
  isLoading: boolean;
  isSyncing: boolean;
  error: string | null;
  lastSyncedAt: Date | null;
  resourceStatus: DataContextStatus;

  // Authoritative Server Actions
  refreshAll: () => Promise<void>;
  createStudent: (studentData: Partial<Student>) => Promise<{ success: boolean; data?: any; error?: string }>;
  createStaff: (staffData: Partial<Staff>) => Promise<{ success: boolean; data?: any; error?: string }>;
  createAdmission: (admissionData: Partial<AdmissionApplication>) => Promise<{ success: boolean; data?: any; error?: string }>;
  updateAdmissionStatus: (id: string, status: string) => Promise<{ success: boolean; data?: any; error?: string }>;
  recordPayment: (paymentData: Partial<FeePayment>) => Promise<{ success: boolean; data?: any; error?: string }>;
  saveAssessmentScore: (scoreData: {
    studentId: string;
    classId?: string;
    subjectId: string;
    termId?: string;
    sessionId?: string;
    assessmentType: string;
    score: number;
    maxScore?: number;
  }) => Promise<{ success: boolean; data?: any; error?: string }>;
  recordAttendance: (payload: {
    classId?: string;
    termId?: string;
    date: string;
    records: Array<{ studentId: string; status: string; arrivalTime?: string; reason?: string }>;
  }) => Promise<{ success: boolean; data?: any; error?: string }>;
  fetchClassAttendance: (classId: string, date?: string) => Promise<{ success: boolean; data?: any[]; error?: string }>;
  lessonNotes: LessonNote[];
  fetchLessonNotes: (filters?: Record<string, any>) => Promise<LessonNote[]>;
  createLessonNote: (data: Partial<LessonNote>) => Promise<{ success: boolean; data?: LessonNote; error?: string }>;
  incrementLessonNoteDownload: (id: string) => Promise<number>;
  submitLessonInquiry: (noteId: string, payload: { parentName: string; studentName?: string; question: string; guardianPhone?: string }) => Promise<{ success: boolean; data?: any; error?: string }>;
  replyLessonInquiry: (inquiryId: string, reply: string) => Promise<{ success: boolean; data?: any; error?: string }>;
  fetchClassDomainAssessments: (classId: string, termId?: string, schoolId?: string) => Promise<{ success: boolean; data?: ClassDomainProgress; error?: string }>;
  fetchStudentDomainAssessment: (studentId: string, termId?: string, schoolId?: string) => Promise<{ success: boolean; data?: StudentDomainAssessment; error?: string }>;
  saveStudentDomainAssessment: (payload: {
    studentId: string;
    schoolId?: string;
    classId?: string;
    termId?: string;
    affective?: Partial<AffectiveDomain> | null;
    psychomotor?: Partial<PsychomotorDomain> | null;
    formTutorRemark?: string | null;
    sportsMasterRemark?: string | null;
    guidanceCounselorRemark?: string | null;
    principalRemark?: string | null;
    formTutorName?: string | null;
    sportsMasterName?: string | null;
    guidanceCounselorName?: string | null;
    principalName?: string | null;
    principalTitle?: string | null;
    approvalStatus?: 'Draft' | 'Approved & Published' | 'Requires Correction';
  }) => Promise<{ success: boolean; data?: StudentDomainAssessment; error?: string }>;
}

const DataContext = createContext<DataContextType | undefined>(undefined);

// Helper for authenticated requests
export function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const token = sessionStorage.getItem('bummpt_token');
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export const DataProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { isAuthenticated, currentUser } = useAuth();

  const [students, setStudents] = useState<Student[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [schools, setSchools] = useState<DbSchool[]>([]);
  const [classes, setClasses] = useState<DbClass[]>([]);
  const [payments, setPayments] = useState<FeePayment[]>([]);
  const [feeSchedules, setFeeSchedules] = useState<FeeSchedule[]>([]);
  const [admissions, setAdmissions] = useState<AdmissionApplication[]>([]);
  const [assessments, setAssessments] = useState<AssessmentScore[]>([]);
  const [bursaries, setBursaries] = useState<any[]>([]);
  const [lessonNotes, setLessonNotes] = useState<LessonNote[]>([]);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  const [resourceStatus, setResourceStatus] = useState<DataContextStatus>({
    students: 'IDLE',
    staff: 'IDLE',
    schools: 'IDLE',
    classes: 'IDLE',
    payments: 'IDLE',
    feeSchedules: 'IDLE',
    admissions: 'IDLE',
    assessments: 'IDLE',
    bursaries: 'IDLE',
    lessonNotes: 'IDLE',
  });

  // Map server DB student row to UI Student interface
  const mapDbStudent = useCallback((s: any, classLevelMap: Record<string, ClassLevel>): Student => {
    const classLevel = (classLevelMap[s.current_class_id] || s.current_class || s.currentClass || '') as ClassLevel;
    const arm = s.arm || (classLevel ? getSchoolArm(classLevel) : 'secondary');
    
    return {
      id: s.id,
      admissionNumber: s.admission_number || s.admissionNumber || `ADM-${s.id.slice(0, 6)}`,
      fullName: s.full_name || s.fullName || `${s.first_name || ''} ${s.surname || ''}`.trim(),
      gender: s.gender === 'Female' ? 'Female' : 'Male',
      dateOfBirth: s.date_of_birth ? new Date(s.date_of_birth).toISOString().split('T')[0] : (s.dateOfBirth || undefined),
      currentClass: classLevel,
      arm: arm,
      house: s.house || undefined,
      guardianName: s.guardian_name || s.guardianName || undefined,
      guardianPhone: s.guardian_phone || s.guardianPhone || undefined,
      guardianEmail: s.guardian_email || s.guardianEmail || undefined,
      address: s.address || undefined,
      stateOfOrigin: s.state_of_origin || s.stateOfOrigin || undefined,
      dateEnrolled: s.date_enrolled ? new Date(s.date_enrolled).toISOString().split('T')[0] : (s.dateEnrolled || undefined),
      status: s.status === 'Withdrawn' || s.status === 'Graduated' || s.status === 'Suspended' ? s.status : 'Active',
      isPrefect: !!s.is_prefect,
      prefectRole: s.prefect_role || undefined,
      avatarUrl: s.avatar_url || undefined,
    };
  }, []);

  // Map server DB staff row to UI Staff interface
  const mapDbStaff = useCallback((st: any, classLevelMap: Record<string, ClassLevel>): Staff => {
    const assignedClass = st.assigned_class_id ? classLevelMap[st.assigned_class_id] : undefined;
    return {
      id: st.id,
      staffId: st.staff_id_number || st.staffId || `STF-${st.id.slice(0, 6).toUpperCase()}`,
      fullName: st.full_name || st.fullName || `${st.first_name || ''} ${st.surname || ''}`.trim(),
      type: st.staff_type === 'Non-Teaching' ? 'Non-Teaching' : 'Teaching',
      departmentId: st.department_id || st.departmentId || '',
      arm: st.arm || 'All',
      designation: st.designation || '',
      role: (st.role as any) || 'Staff',
      assignedClass: assignedClass || st.assignedClass,
      qualifications: st.qualifications || '',
      email: st.email || '',
      phone: st.phone || '',
      dateJoined: st.date_joined ? new Date(st.date_joined).toISOString().split('T')[0] : (st.dateJoined || ''),
      status: st.status === 'On Leave' || st.status === 'Resigned' ? st.status : 'Active',
    };
  }, []);

  // Map server DB payment row to UI FeePayment interface
  const mapDbPayment = useCallback((p: any, classLevelMap: Record<string, ClassLevel>): FeePayment => {
    const classLevel = (classLevelMap[p.class_id] || p.class_level || p.classLevel || '') as ClassLevel;
    const arm = p.arm || (classLevel ? getSchoolArm(classLevel) : 'secondary');
    const amountPaid = Number(p.amount_paid ?? p.amountPaid ?? 0);
    const totalBilled = Number(p.total_billed ?? p.totalBilled ?? amountPaid);
    const balance = Number(p.balance ?? Math.max(0, totalBilled - amountPaid));

    return {
      id: p.id,
      receiptNumber: p.receipt_number || p.receiptNumber || `REC-${p.id.slice(0, 8).toUpperCase()}`,
      studentId: p.student_id || p.studentId || '',
      classLevel,
      arm,
      term: (p.term || p.term_name || '') as any,
      academicYear: (p.academic_year || p.session_name || '') as any,
      amountPaid,
      totalBilled,
      balance,
      paymentDate: p.payment_date ? new Date(p.payment_date).toISOString().split('T')[0] : (p.paymentDate || ''),
      paymentMethod: (p.payment_method || p.paymentMethod || '') as any,
      status: p.status || (balance <= 0 && amountPaid > 0 ? 'Fully Paid' : amountPaid > 0 ? 'Partial' : 'Unpaid'),
      collectedBy: p.collected_by || p.collectedBy || '',
    };
  }, []);

  // Map server DB admission row to UI AdmissionApplication interface
  const mapDbAdmission = useCallback((a: any, classLevelMap: Record<string, ClassLevel>): AdmissionApplication => {
    const appliedClass = (classLevelMap[a.applied_class_id] || a.applied_class || a.appliedClass || '') as ClassLevel;
    const arm = a.arm || (appliedClass ? getSchoolArm(appliedClass) : 'secondary');

    return {
      id: a.id,
      applicationNumber: a.application_number || a.applicationNumber || `ADM-${a.id.slice(0, 6)}`,
      studentName: a.applicant_name || a.applicantName || a.studentName || '',
      appliedClass,
      arm,
      guardianName: a.guardian_name || a.guardianName || '',
      guardianPhone: a.guardian_phone || a.guardianPhone || '',
      guardianEmail: a.guardian_email || a.guardianEmail || '',
      previousSchool: a.previous_school || a.previousSchool || undefined,
      entranceExamScore: (a.entrance_exam_score !== undefined && a.entrance_exam_score !== null) ? Number(a.entrance_exam_score) : (a.entranceExamScore !== undefined ? Number(a.entranceExamScore) : undefined),
      interviewScore: (a.interview_score !== undefined && a.interview_score !== null) ? Number(a.interview_score) : (a.interviewScore !== undefined ? Number(a.interviewScore) : undefined),
      status: a.status || 'SUBMITTED',
      submittedDate: a.submitted_at ? new Date(a.submitted_at).toISOString().split('T')[0] : (a.submittedDate || ''),
      developmentalReadinessScore: (a.readiness_score !== undefined && a.readiness_score !== null) ? Number(a.readiness_score) : (a.developmentalReadinessScore !== undefined ? Number(a.developmentalReadinessScore) : undefined),
      immunizationCompleted: a.immunization_completed !== undefined ? !!a.immunization_completed : (a.immunizationCompleted !== undefined ? !!a.immunizationCompleted : undefined),
      toiletTrained: a.toilet_trained !== undefined ? !!a.toilet_trained : (a.toiletTrained !== undefined ? !!a.toiletTrained : undefined),
    };
  }, []);

  // Map server DB assessment row to UI AssessmentScore interface
  const mapDbAssessment = useCallback((ass: any, classLevelMap: Record<string, ClassLevel>): AssessmentScore => {
    const classLevel = (classLevelMap[ass.class_id] || ass.class_level || ass.classLevel || '') as ClassLevel;
    const ca1 = ass.ca1_score !== undefined && ass.ca1_score !== null ? Number(ass.ca1_score) : (ass.ca1 !== undefined && ass.ca1 !== null ? Number(ass.ca1) : undefined);
    const ca2 = ass.ca2_score !== undefined && ass.ca2_score !== null ? Number(ass.ca2_score) : (ass.ca2 !== undefined && ass.ca2 !== null ? Number(ass.ca2) : undefined);
    const assignment = ass.assignment_score !== undefined && ass.assignment_score !== null ? Number(ass.assignment_score) : (ass.assignment !== undefined && ass.assignment !== null ? Number(ass.assignment) : undefined);
    const attendance = ass.attendance_score !== undefined && ass.attendance_score !== null ? Number(ass.attendance_score) : (ass.attendance !== undefined && ass.attendance !== null ? Number(ass.attendance) : undefined);
    const examScore = ass.exam_score !== undefined && ass.exam_score !== null ? Number(ass.exam_score) : (ass.examScore !== undefined && ass.examScore !== null ? Number(ass.examScore) : undefined);

    const hasAnyCa = ca1 !== undefined || ca2 !== undefined || assignment !== undefined || attendance !== undefined;
    const totalCa = hasAnyCa ? (ca1 || 0) + (ca2 || 0) + (assignment || 0) + (attendance || 0) : undefined;
    const hasScores = totalCa !== undefined || examScore !== undefined;
    const totalScore = hasScores ? (totalCa || 0) + (examScore || 0) : undefined;

    let grade: string | undefined = undefined;
    let remark: string | undefined = undefined;

    if (totalScore !== undefined) {
      if (totalScore >= 75) { grade = 'A1'; remark = 'Distinction'; }
      else if (totalScore >= 70) { grade = 'B2'; remark = 'Very Good'; }
      else if (totalScore >= 65) { grade = 'B3'; remark = 'Good'; }
      else if (totalScore >= 60) { grade = 'C4'; remark = 'Credit'; }
      else if (totalScore >= 55) { grade = 'C5'; remark = 'Credit'; }
      else if (totalScore >= 50) { grade = 'C6'; remark = 'Credit'; }
      else if (totalScore >= 45) { grade = 'D7'; remark = 'Pass'; }
      else if (totalScore >= 40) { grade = 'E8'; remark = 'Pass'; }
      else { grade = 'F9'; remark = 'Fail'; }
    }

    return {
      studentId: ass.student_id || ass.studentId || '',
      subjectId: ass.subject_id || ass.subjectId || '',
      classLevel,
      term: (ass.term || ass.term_name || '') as any,
      academicYear: (ass.academic_year || ass.session_name || '') as any,
      ca1: ca1 ?? 0,
      ca2: ca2 ?? 0,
      assignment: assignment ?? 0,
      attendance: attendance ?? 0,
      totalCa: totalCa ?? 0,
      examScore: examScore ?? 0,
      totalScore: totalScore ?? 0,
      grade: grade || (hasScores ? 'F9' : '-'),
      remark: remark || (hasScores ? 'Fail' : 'Not recorded'),
    };
  }, []);

  // Map server DB fee structures to FeeSchedule interface
  const mapDbFeeStructureToSchedules = useCallback((structures: any[], classLevelMap: Record<string, ClassLevel>): FeeSchedule[] => {
    const scheduleMap = new Map<string, FeeSchedule>();
    for (const s of structures) {
      const classLevel = (classLevelMap[s.class_id] || s.class_level || s.classLevel || '') as ClassLevel;
      if (!classLevel) continue;
      const arm = s.arm || getSchoolArm(classLevel);
      const scheduleKey = `${classLevel}_${s.term_name || s.term || ''}_${s.session_name || s.academic_year || ''}`;
      if (!scheduleMap.has(scheduleKey)) {
        scheduleMap.set(scheduleKey, {
          classLevel,
          arm,
          term: (s.term_name || s.term || '') as any,
          academicYear: (s.session_name || s.academic_year || s.academicYear || '') as any,
          items: [],
          totalAmount: 0,
        });
      }
      const sched = scheduleMap.get(scheduleKey)!;
      sched.items.push({
        id: s.id,
        name: s.name || '',
        amount: Number(s.amount || 0),
        isCompulsory: !!s.is_mandatory,
        category: s.category_name || s.category || '',
      });
      sched.totalAmount += Number(s.amount || 0);
    }
    return Array.from(scheduleMap.values());
  }, []);

  // Authoritative fetch function - Zero Mock Fallback
  const refreshAll = useCallback(async () => {
    if (!isAuthenticated) return;

    setIsSyncing(true);
    setError(null);
    setResourceStatus({
      students: 'LOADING',
      staff: 'LOADING',
      schools: 'LOADING',
      classes: 'LOADING',
      payments: 'LOADING',
      feeSchedules: 'LOADING',
      admissions: 'LOADING',
      assessments: 'LOADING',
      bursaries: 'LOADING',
      lessonNotes: 'LOADING',
    });

    const headers = getAuthHeaders();
    const fetchOptions: RequestInit = {
      headers,
      credentials: 'include',
    };

    try {
      // 1. Fetch Schools first
      const schoolsRes = await fetch('/api/v1/schools', fetchOptions);
      let fetchedSchools: DbSchool[] = [];
      if (schoolsRes.ok) {
        const data = await schoolsRes.json();
        fetchedSchools = data.data || [];
        setSchools(fetchedSchools);
        setResourceStatus(prev => ({ ...prev, schools: fetchedSchools.length > 0 ? 'SUCCESS' : 'EMPTY' }));
      } else {
        setSchools([]);
        setResourceStatus(prev => ({ ...prev, schools: 'ERROR' }));
      }

      // 2. Fetch Classes
      const primarySchoolId = currentUser?.schoolId || fetchedSchools[0]?.id || '';
      const classesUrl = primarySchoolId ? `/api/v1/classes?school_id=${primarySchoolId}` : '/api/v1/classes';
      const classesRes = await fetch(classesUrl, fetchOptions);
      let fetchedClasses: DbClass[] = [];
      const classLevelMap: Record<string, ClassLevel> = {};

      if (classesRes.ok) {
        const data = await classesRes.json();
        fetchedClasses = data.data || [];
        setClasses(fetchedClasses);
        fetchedClasses.forEach(c => {
          classLevelMap[c.id] = c.level;
        });
        setResourceStatus(prev => ({ ...prev, classes: fetchedClasses.length > 0 ? 'SUCCESS' : 'EMPTY' }));
      } else {
        setClasses([]);
        setResourceStatus(prev => ({ ...prev, classes: 'ERROR' }));
      }

      // 3. Fetch Students, Staff, Payments, Admissions, Fees, Bursary, Assessments in parallel
      const [studentsRes, staffRes, paymentsRes, admissionsRes, feeRes, bursaryRes, assessRes] = await Promise.all([
        fetch('/api/v1/students?limit=200', fetchOptions).catch(() => null),
        fetch('/api/v1/staff?limit=100', fetchOptions).catch(() => null),
        fetch('/api/v1/payments?limit=100', fetchOptions).catch(() => null),
        fetch('/api/v1/admissions?limit=100', fetchOptions).catch(() => null),
        fetch('/api/v1/fees/structures', fetchOptions).catch(() => null),
        fetch('/api/v1/bursary?limit=100', fetchOptions).catch(() => null),
        fetch('/api/v1/assessments?limit=300', fetchOptions).catch(() => null),
      ]);

      // Parse Students
      if (studentsRes && studentsRes.ok) {
        const data = await studentsRes.json();
        const rawList = data.data || data.students || [];
        const mapped = rawList.map((s: any) => mapDbStudent(s, classLevelMap));
        setStudents(mapped);
        setResourceStatus(prev => ({ ...prev, students: mapped.length > 0 ? 'SUCCESS' : 'EMPTY' }));
      } else {
        setStudents([]);
        setResourceStatus(prev => ({ ...prev, students: 'ERROR' }));
      }

      // Parse Staff
      if (staffRes && staffRes.ok) {
        const data = await staffRes.json();
        const rawList = data.data || [];
        const mapped = rawList.map((st: any) => mapDbStaff(st, classLevelMap));
        setStaff(mapped);
        setResourceStatus(prev => ({ ...prev, staff: mapped.length > 0 ? 'SUCCESS' : 'EMPTY' }));
      } else {
        setStaff([]);
        setResourceStatus(prev => ({ ...prev, staff: 'ERROR' }));
      }

      // Parse Payments
      if (paymentsRes && paymentsRes.ok) {
        const data = await paymentsRes.json();
        const rawList = data.data || [];
        const mapped = rawList.map((p: any) => mapDbPayment(p, classLevelMap));
        setPayments(mapped);
        setResourceStatus(prev => ({ ...prev, payments: mapped.length > 0 ? 'SUCCESS' : 'EMPTY' }));
      } else {
        setPayments([]);
        setResourceStatus(prev => ({ ...prev, payments: 'ERROR' }));
      }

      // Parse Admissions
      if (admissionsRes && admissionsRes.ok) {
        const data = await admissionsRes.json();
        const rawList = data.data || [];
        const mapped = rawList.map((a: any) => mapDbAdmission(a, classLevelMap));
        setAdmissions(mapped);
        setResourceStatus(prev => ({ ...prev, admissions: mapped.length > 0 ? 'SUCCESS' : 'EMPTY' }));
      } else {
        setAdmissions([]);
        setResourceStatus(prev => ({ ...prev, admissions: 'ERROR' }));
      }

      // Parse Fee Schedules
      if (feeRes && feeRes.ok) {
        const data = await feeRes.json();
        const rawList = data.data || [];
        const mapped = mapDbFeeStructureToSchedules(rawList, classLevelMap);
        setFeeSchedules(mapped);
        setResourceStatus(prev => ({ ...prev, feeSchedules: mapped.length > 0 ? 'SUCCESS' : 'EMPTY' }));
      } else {
        setFeeSchedules([]);
        setResourceStatus(prev => ({ ...prev, feeSchedules: 'ERROR' }));
      }

      // Parse Bursary
      if (bursaryRes && bursaryRes.ok) {
        const data = await bursaryRes.json();
        const rawList = data.data || [];
        setBursaries(rawList);
        setResourceStatus(prev => ({ ...prev, bursaries: rawList.length > 0 ? 'SUCCESS' : 'EMPTY' }));
      } else {
        setBursaries([]);
        setResourceStatus(prev => ({ ...prev, bursaries: 'ERROR' }));
      }

      // Parse Assessments
      if (assessRes && assessRes.ok) {
        const data = await assessRes.json();
        const rawList = data.data || [];
        const mapped = rawList.map((ass: any) => mapDbAssessment(ass, classLevelMap));
        setAssessments(mapped);
        setResourceStatus(prev => ({ ...prev, assessments: mapped.length > 0 ? 'SUCCESS' : 'EMPTY' }));
      } else {
        setAssessments([]);
        setResourceStatus(prev => ({ ...prev, assessments: 'ERROR' }));
      }

      // Fetch Lesson Notes
      try {
        const notesRes = await fetch('/api/v1/lesson-notes', fetchOptions);
        if (notesRes.ok) {
          const notesData = await notesRes.json();
          if (notesData.success && Array.isArray(notesData.data)) {
            setLessonNotes(notesData.data);
            setResourceStatus(prev => ({ ...prev, lessonNotes: notesData.data.length > 0 ? 'SUCCESS' : 'EMPTY' }));
          } else {
            setLessonNotes([]);
            setResourceStatus(prev => ({ ...prev, lessonNotes: 'EMPTY' }));
          }
        } else {
          setLessonNotes([]);
          setResourceStatus(prev => ({ ...prev, lessonNotes: 'ERROR' }));
        }
      } catch (err: any) {
        setLessonNotes([]);
        setResourceStatus(prev => ({ ...prev, lessonNotes: 'ERROR' }));
      }

      setLastSyncedAt(new Date());
    } catch (err: any) {
      console.error('[DataContext] Server sync error:', err?.message);
      setError(err?.message || 'Server synchronization failed.');
      setResourceStatus({
        students: 'ERROR',
        staff: 'ERROR',
        schools: 'ERROR',
        classes: 'ERROR',
        payments: 'ERROR',
        feeSchedules: 'ERROR',
        admissions: 'ERROR',
        assessments: 'ERROR',
        bursaries: 'ERROR',
        lessonNotes: 'ERROR',
      });
    } finally {
      setIsLoading(false);
      setIsSyncing(false);
    }
  }, [isAuthenticated, currentUser, mapDbStudent, mapDbStaff, mapDbPayment, mapDbAdmission, mapDbAssessment, mapDbFeeStructureToSchedules]);

  // Initial fetch on authentication
  useEffect(() => {
    if (isAuthenticated) {
      refreshAll();
    } else {
      setIsLoading(false);
    }
  }, [isAuthenticated, refreshAll]);

  // Server Authoritative Mutations
  const createStudent = async (studentData: Partial<Student>) => {
    try {
      const headers = getAuthHeaders();
      const res = await fetch('/api/v1/students', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          fullName: studentData.fullName,
          gender: studentData.gender,
          dateOfBirth: studentData.dateOfBirth,
          guardianName: studentData.guardianName,
          guardianPhone: studentData.guardianPhone,
          guardianEmail: studentData.guardianEmail,
          address: studentData.address,
          stateOfOrigin: studentData.stateOfOrigin,
          currentClass: studentData.currentClass,
          arm: studentData.arm || (studentData.currentClass ? getSchoolArm(studentData.currentClass) : 'secondary'),
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        await refreshAll();
        return { success: true, data: data.data };
      }
      return { success: false, error: data.message || 'Failed to create student.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const createStaff = async (staffData: Partial<Staff>) => {
    try {
      const headers = getAuthHeaders();
      const res = await fetch('/api/v1/staff', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify(staffData),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        await refreshAll();
        return { success: true, data: data.data };
      }
      return { success: false, error: data.message || 'Failed to create staff member.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const createAdmission = async (admissionData: Partial<AdmissionApplication>) => {
    try {
      const headers = getAuthHeaders();
      const res = await fetch('/api/v1/admissions', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          applicant_name: admissionData.studentName,
          guardian_name: admissionData.guardianName,
          guardian_phone: admissionData.guardianPhone,
          guardian_email: admissionData.guardianEmail,
          applied_class: admissionData.appliedClass,
          previous_school: admissionData.previousSchool,
          entrance_exam_score: admissionData.entranceExamScore,
          interview_score: admissionData.interviewScore,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        await refreshAll();
        return { success: true, data: data.data };
      }
      return { success: false, error: data.message || 'Failed to record admission.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const updateAdmissionStatus = async (id: string, status: string) => {
    try {
      const headers = getAuthHeaders();
      const res = await fetch(`/api/v1/admissions/${id}/status`, {
        method: 'PATCH',
        headers,
        credentials: 'include',
        body: JSON.stringify({ status }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        await refreshAll();
        return { success: true, data: data.data };
      }
      return { success: false, error: data.message || 'Failed to update admission status.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const recordPayment = async (paymentData: Partial<FeePayment>) => {
    try {
      const headers = getAuthHeaders();
      const res = await fetch('/api/v1/payments', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          student_id: paymentData.studentId,
          amount_paid: paymentData.amountPaid,
          payment_method: paymentData.paymentMethod,
          term: paymentData.term,
          academic_year: paymentData.academicYear,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        await refreshAll();
        return { success: true, data: data.data };
      }
      return { success: false, error: data.message || 'Failed to record fee payment.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const saveAssessmentScore = async (scoreData: {
    studentId: string;
    classId?: string;
    subjectId: string;
    termId?: string;
    sessionId?: string;
    assessmentType: string;
    score: number;
    maxScore?: number;
  }) => {
    try {
      const headers = getAuthHeaders();
      const res = await fetch('/api/v1/assessments', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          student_id: scoreData.studentId,
          class_id: scoreData.classId,
          subject_id: scoreData.subjectId,
          term_id: scoreData.termId,
          academic_session_id: scoreData.sessionId,
          assessment_type: scoreData.assessmentType,
          score: scoreData.score,
          max_score: scoreData.maxScore,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, data: data.data };
      }
      return { success: false, error: data.message || 'Failed to record assessment score.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const recordAttendance = async (payload: {
    classId?: string;
    termId?: string;
    date: string;
    records: Array<{ studentId: string; status: string; arrivalTime?: string; reason?: string }>;
  }) => {
    try {
      const headers = getAuthHeaders();
      const res = await fetch('/api/v1/attendance', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          class_id: payload.classId,
          term_id: payload.termId,
          date: payload.date,
          records: payload.records,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, data: data.data };
      }
      return { success: false, error: data.message || data.error || 'Failed to record attendance.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const fetchClassAttendance = async (classId: string, date?: string) => {
    try {
      const headers = getAuthHeaders();
      const url = date
        ? `/api/v1/attendance/class/${encodeURIComponent(classId)}?date=${encodeURIComponent(date)}`
        : `/api/v1/attendance/class/${encodeURIComponent(classId)}`;
      const res = await fetch(url, { headers, credentials: 'include' });
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, data: data.data || [] };
      }
      return { success: false, error: data.message || data.error || 'Failed to fetch attendance.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const fetchLessonNotes = useCallback(async (filters?: Record<string, any>): Promise<LessonNote[]> => {
    try {
      const params = new URLSearchParams();
      if (filters) {
        Object.entries(filters).forEach(([k, v]) => {
          if (v !== undefined && v !== null && v !== 'All') {
            params.append(k, String(v));
          }
        });
      }
      const res = await fetch(`/api/v1/lesson-notes?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setLessonNotes(json.data);
          return json.data;
        }
      }
      return [];
    } catch (err: any) {
      console.error('[DataContext] Failed to fetch lesson notes:', err?.message);
      return [];
    }
  }, []);

  const createLessonNote = async (data: Partial<LessonNote>) => {
    try {
      const headers = getAuthHeaders();
      const res = await fetch('/api/v1/lesson-notes', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify(data),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setLessonNotes((prev) => [json.data, ...prev]);
        return { success: true, data: json.data };
      }
      return { success: false, error: json.message || json.error || 'Failed to publish lesson note.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const incrementLessonNoteDownload = async (id: string): Promise<number> => {
    try {
      setLessonNotes((prev) =>
        prev.map((n) => (n.id === id ? { ...n, downloadCount: (n.downloadCount || 0) + 1 } : n))
      );
      const res = await fetch(`/api/v1/lesson-notes/${id}/increment-download`, { method: 'POST' });
      const json = await res.json();
      return json.downloadCount || 1;
    } catch {
      return 1;
    }
  };

  const submitLessonInquiry = async (
    noteId: string, 
    payload: { parentName: string; studentName?: string; question: string; guardianPhone?: string }
  ) => {
    try {
      const headers = getAuthHeaders();
      const res = await fetch(`/api/v1/lesson-notes/${noteId}/feedback`, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        return { success: true, data: json.data };
      }
      return { success: false, error: json.message || json.error || 'Failed to submit inquiry.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const replyLessonInquiry = async (inquiryId: string, reply: string) => {
    try {
      const headers = getAuthHeaders();
      const res = await fetch(`/api/v1/lesson-notes/inquiries/${inquiryId}/reply`, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ reply }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        return { success: true, data: json.data };
      }
      return { success: false, error: json.message || json.error || 'Failed to reply to inquiry.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const fetchClassDomainAssessments = async (
    classId: string,
    termId?: string,
    schoolId?: string
  ): Promise<{ success: boolean; data?: ClassDomainProgress; error?: string }> => {
    try {
      const url = new URL(`/api/v1/results/domains/class/${encodeURIComponent(classId)}`, window.location.origin);
      if (termId) url.searchParams.set('term_id', termId);
      const effectiveSchoolId = schoolId || currentUser?.schoolId || schools[0]?.id || '';
      if (effectiveSchoolId) url.searchParams.set('school_id', effectiveSchoolId);

      const res = await fetch(url.toString(), {
        headers: getAuthHeaders(),
        credentials: 'include',
      });
      const json = await res.json();
      if (res.ok && json.success) {
        return { success: true, data: json.data };
      }
      return { success: false, error: json.message || json.error || 'Failed to fetch class domain assessments.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const fetchStudentDomainAssessment = async (
    studentId: string,
    termId?: string,
    schoolId?: string
  ): Promise<{ success: boolean; data?: StudentDomainAssessment; error?: string }> => {
    try {
      const url = new URL(`/api/v1/results/domains/student/${encodeURIComponent(studentId)}`, window.location.origin);
      if (termId) url.searchParams.set('term_id', termId);
      const effectiveSchoolId = schoolId || currentUser?.schoolId || schools[0]?.id || '';
      if (effectiveSchoolId) url.searchParams.set('school_id', effectiveSchoolId);

      const res = await fetch(url.toString(), {
        headers: getAuthHeaders(),
        credentials: 'include',
      });
      const json = await res.json();
      if (res.ok && json.success) {
        return { success: true, data: json.data };
      }
      return { success: false, error: json.message || json.error || 'Failed to fetch student domain assessment.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const saveStudentDomainAssessment = async (
    payload: {
      studentId: string;
      schoolId?: string;
      classId?: string;
      termId?: string;
      affective?: Partial<AffectiveDomain> | null;
      psychomotor?: Partial<PsychomotorDomain> | null;
      formTutorRemark?: string | null;
      sportsMasterRemark?: string | null;
      guidanceCounselorRemark?: string | null;
      principalRemark?: string | null;
      formTutorName?: string | null;
      sportsMasterName?: string | null;
      guidanceCounselorName?: string | null;
      principalName?: string | null;
      principalTitle?: string | null;
      approvalStatus?: 'Draft' | 'Approved & Published' | 'Requires Correction';
    }
  ): Promise<{ success: boolean; data?: StudentDomainAssessment; error?: string }> => {
    try {
      const effectiveSchoolId = payload.schoolId || currentUser?.schoolId || schools[0]?.id || undefined;
      const res = await fetch('/api/v1/results/domains/save', {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          ...payload,
          ...(effectiveSchoolId ? { schoolId: effectiveSchoolId } : {}),
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        return { success: true, data: json.data };
      }
      return { success: false, error: json.message || json.error || 'Failed to save domain assessment.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  return (
    <DataContext.Provider
      value={{
        students,
        staff,
        schools,
        classes,
        payments,
        feeSchedules,
        admissions,
        assessments,
        bursaries,
        lessonNotes,
        isLoading,
        isSyncing,
        error,
        lastSyncedAt,
        resourceStatus,
        refreshAll,
        createStudent,
        createStaff,
        createAdmission,
        updateAdmissionStatus,
        recordPayment,
        saveAssessmentScore,
        recordAttendance,
        fetchClassAttendance,
        fetchLessonNotes,
        createLessonNote,
        incrementLessonNoteDownload,
        submitLessonInquiry,
        replyLessonInquiry,
        fetchClassDomainAssessments,
        fetchStudentDomainAssessment,
        saveStudentDomainAssessment,
      }}
    >
      {children}
    </DataContext.Provider>
  );
};

export const useData = () => {
  const context = useContext(DataContext);
  if (!context) {
    throw new Error('useData must be used within a DataProvider');
  }
  return context;
};
