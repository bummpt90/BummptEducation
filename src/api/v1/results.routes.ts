/**
 * BummptEducation — Academic Results & Broadsheet API Routes (/api/v1/results)
 * 
 * Server-authoritative endpoints for student terminal results,
 * class broadsheet compilation, position ranking, and multi-tenant isolation.
 */

import { Router } from 'express';
import { authenticateUser, requirePermission, requireSchoolScope } from '../../auth/middleware';
import { academicResultRepository } from '../../db/repositories/academicResult.repository';
import { reportCardRepository } from '../../db/repositories/reportCard.repository';
import { parentRepository } from '../../db/repositories/parent.repository';
import { query } from '../../db/client';
import type { AuthenticatedRequest } from '../../auth/types';

export const resultsRouter = Router();
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/v1/results/student/:id
 * Retrieves comprehensive term result card for a specific student.
 */
resultsRouter.get(
  '/student/:id',
  authenticateUser,
  requirePermission('results.view'),
  requireSchoolScope(),
  async (req: AuthenticatedRequest, res) => {
    try {
      const studentId = req.params.id;
      let targetSchoolId = (req.query.school_id as string) || (req.query.schoolId as string);

      if (!req.user?.isSuperAdmin && !req.user?.isStateOfficer) {
        targetSchoolId = req.user?.schoolId || '';
      }

      // If user is a student, ensure they can only view their own result
      if (req.user?.role === 'student') {
        const studentUserRes = await query<{ id: string }>(
          'SELECT id FROM students WHERE user_id = $1 OR id = $2 LIMIT 1;',
          [req.user.id, studentId]
        );
        if (!studentUserRes.rows[0] || studentUserRes.rows[0].id !== studentId) {
          res.status(403).json({
            success: false,
            error: 'ACCESS_DENIED',
            message: 'Students may only access their own academic results.',
          });
          return;
        }
      }

      // Phase 8B: If user is a parent, verify authoritative parent-student relationship and publication status
      if (req.user?.role === 'parent') {
        const { isLinked } = await parentRepository.verifyParentStudentRelationshipByUserId(
          req.user.id,
          studentId
        );
        if (!isLinked) {
          res.status(403).json({
            success: false,
            error: 'FORBIDDEN_RELATIONSHIP',
            message: 'You are not authorized to view academic results for this student.',
          });
          return;
        }
      }

      // Verify student belongs to target school
      const studentCheck = await query<{ school_id: string }>(
        'SELECT school_id FROM students WHERE id = $1 LIMIT 1;',
        [studentId]
      );

      if (!studentCheck.rows[0]) {
        res.status(404).json({
          success: false,
          error: 'STUDENT_NOT_FOUND',
          message: 'Student record not found.',
        });
        return;
      }

      const actualSchoolId = studentCheck.rows[0].school_id;

      if (!req.user?.isSuperAdmin && !req.user?.isStateOfficer) {
        if (actualSchoolId !== targetSchoolId) {
          res.status(403).json({
            success: false,
            error: 'TENANT_ISOLATION_VIOLATION',
            message: 'Access denied: Student belongs to another school tenant.',
          });
          return;
        }
      }

      // Determine term
      let termId = (req.query.term_id as string) || (req.query.termId as string);
      if (!termId) {
        const currentTermRes = await query<{ id: string }>(
          'SELECT id FROM academic_terms WHERE is_current = TRUE LIMIT 1;'
        );
        termId = currentTermRes.rows[0]?.id;
      }

      if (!termId) {
        res.status(400).json({
          success: false,
          error: 'MISSING_TERM_ID',
          message: 'term_id query parameter is required.',
        });
        return;
      }

      // Phase 8B: Parent publication check
      if (req.user?.role === 'parent') {
        const rc = await reportCardRepository.findByStudentAndTerm(studentId, termId);
        if (!rc || !rc.isParentViewable || rc.approvalStatus !== 'Approved & Published') {
          res.status(403).json({
            success: false,
            error: 'REPORT_NOT_PUBLISHED',
            message: 'This academic report is not currently published for parent access.',
          });
          return;
        }
      }

      const result = await academicResultRepository.getStudentTermResult(
        actualSchoolId,
        studentId,
        termId
      );

      res.json({
        success: true,
        data: result,
      });
    } catch (error: any) {
      console.error('[ResultsAPI] Failed to retrieve student result:', error);
      if (error.message?.includes('NOT_FOUND')) {
        res.status(404).json({
          success: false,
          error: 'NOT_FOUND',
          message: error.message,
        });
        return;
      }

      res.status(500).json({
        success: false,
        error: 'INTERNAL_ERROR',
        message: error.message || 'Failed to retrieve student result.',
      });
    }
  }
);

/**
 * GET /api/v1/results/broadsheet/:classId
 * Compiles full class broadsheet with all students x subjects matrix.
 * Restricted to academic staff and administration (blocked for parent & student roles).
 */
resultsRouter.get(
  '/broadsheet/:classId',
  authenticateUser,
  requirePermission('results.view'),
  requireSchoolScope(),
  async (req: AuthenticatedRequest, res) => {
    try {
      // Security Check: Parents and students cannot view whole class broadsheets
      if (req.user?.role === 'parent' || req.user?.role === 'student') {
        res.status(403).json({
          success: false,
          error: 'FORBIDDEN_ROLE',
          message: 'Class broadsheets may only be viewed by academic faculty and school administration.',
        });
        return;
      }

      const classId = req.params.classId;

      // Verify class exists and check school ownership
      const classCheck = await query<{ id: string; school_id: string }>(
        'SELECT id, school_id FROM classes WHERE id = $1 LIMIT 1;',
        [classId]
      );

      if (!classCheck.rows[0]) {
        res.status(404).json({
          success: false,
          error: 'CLASS_NOT_FOUND',
          message: 'Specified class does not exist.',
        });
        return;
      }

      const classSchoolId = classCheck.rows[0].school_id;

      if (!req.user?.isSuperAdmin && !req.user?.isStateOfficer) {
        if (classSchoolId !== req.user?.schoolId) {
          res.status(403).json({
            success: false,
            error: 'TENANT_ISOLATION_VIOLATION',
            message: 'Access denied: Class belongs to another school tenant.',
          });
          return;
        }
      }

      // Determine term
      let termId = (req.query.term_id as string) || (req.query.termId as string);
      if (!termId) {
        const currentTermRes = await query<{ id: string }>(
          'SELECT id FROM academic_terms WHERE is_current = TRUE LIMIT 1;'
        );
        termId = currentTermRes.rows[0]?.id;
      }

      if (!termId) {
        res.status(400).json({
          success: false,
          error: 'MISSING_TERM_ID',
          message: 'term_id query parameter is required.',
        });
        return;
      }

      const broadsheet = await academicResultRepository.getClassBroadsheet(
        classSchoolId,
        classId,
        termId
      );

      res.json({
        success: true,
        data: broadsheet,
      });
    } catch (error: any) {
      console.error('[ResultsAPI] Failed to retrieve class broadsheet:', error);
      if (error.message?.includes('NOT_FOUND')) {
        res.status(404).json({
          success: false,
          error: 'NOT_FOUND',
          message: error.message,
        });
        return;
      }

      res.status(500).json({
        success: false,
        error: 'INTERNAL_ERROR',
        message: error.message || 'Failed to generate class broadsheet.',
      });
    }
  }
);

/**
 * GET /api/v1/results/class/:id
 * Retrieves class results summary.
 */
resultsRouter.get(
  '/class/:id',
  authenticateUser,
  requirePermission('results.view'),
  requireSchoolScope(),
  async (req: AuthenticatedRequest, res) => {
    try {
      const classId = req.params.id;

      const classCheck = await query<{ id: string; school_id: string }>(
        'SELECT id, school_id FROM classes WHERE id = $1 LIMIT 1;',
        [classId]
      );

      if (!classCheck.rows[0]) {
        res.status(404).json({
          success: false,
          error: 'CLASS_NOT_FOUND',
          message: 'Class not found.',
        });
        return;
      }

      const classSchoolId = classCheck.rows[0].school_id;

      if (!req.user?.isSuperAdmin && !req.user?.isStateOfficer) {
        if (classSchoolId !== req.user?.schoolId) {
          res.status(403).json({
            success: false,
            error: 'TENANT_ISOLATION_VIOLATION',
            message: 'Access denied: Class belongs to another school tenant.',
          });
          return;
        }
      }

      let termId = (req.query.term_id as string) || (req.query.termId as string);
      if (!termId) {
        const currentTermRes = await query<{ id: string }>(
          'SELECT id FROM academic_terms WHERE is_current = TRUE LIMIT 1;'
        );
        termId = currentTermRes.rows[0]?.id;
      }

      if (!termId) {
        res.status(400).json({
          success: false,
          error: 'MISSING_TERM_ID',
          message: 'term_id is required.',
        });
        return;
      }

      const broadsheet = await academicResultRepository.getClassBroadsheet(
        classSchoolId,
        classId,
        termId
      );

      res.json({
        success: true,
        data: {
          class: broadsheet.class,
          term: broadsheet.term,
          analytics: broadsheet.analytics,
          studentCount: broadsheet.students.length,
        },
      });
    } catch (error: any) {
      console.error('[ResultsAPI] Failed to retrieve class results:', error);
      res.status(500).json({
        success: false,
        error: 'INTERNAL_ERROR',
        message: error.message || 'Failed to retrieve class results.',
      });
    }
  }
);

/**
 * POST /api/v1/results/publish
 * Principal or Exam Officer endpoint to publish/unpublish a student report card for parent access.
 */
resultsRouter.post(
  '/publish',
  authenticateUser,
  requirePermission('results.publish'),
  requireSchoolScope(),
  async (req: AuthenticatedRequest, res) => {
    try {
      const { studentId, termId, isParentViewable, approvalStatus } = req.body;

      if (!studentId || !termId) {
        res.status(400).json({
          success: false,
          error: 'INVALID_INPUT',
          message: 'studentId and termId are required.',
        });
        return;
      }

      // Check student school
      const stuRes = await query<{ school_id: string }>(
        'SELECT school_id FROM students WHERE id = $1 LIMIT 1;',
        [studentId]
      );
      if (!stuRes.rows[0]) {
        res.status(404).json({ success: false, error: 'STUDENT_NOT_FOUND' });
        return;
      }

      const schoolId = stuRes.rows[0].school_id;
      if (!req.user?.isSuperAdmin && !req.user?.isStateOfficer) {
        if (schoolId !== req.user?.schoolId) {
          res.status(403).json({
            success: false,
            error: 'TENANT_ISOLATION_VIOLATION',
            message: 'Cannot publish report cards for students belonging to another school.',
          });
          return;
        }
      }

      const publishedReport = await reportCardRepository.setReportCardPublication({
        schoolId,
        studentId,
        termId,
        isParentViewable: isParentViewable !== false,
        approvalStatus: approvalStatus || (isParentViewable === false ? 'Draft' : 'Approved & Published'),
        publishedBy: req.user?.id,
      });

      res.json({
        success: true,
        message: isParentViewable !== false ? 'Report card successfully published for parent access.' : 'Report card unpublished.',
        data: publishedReport,
      });
    } catch (error: any) {
      console.error('[ResultsAPI] Failed to publish report card:', error);
      res.status(500).json({
        success: false,
        error: 'INTERNAL_ERROR',
        message: error.message || 'Failed to update report card publication state.',
      });
    }
  }
);

/**
 * GET /api/v1/results/domains/class/:classId
 * Retrieves class-wide domain assessment records and progress stats from PostgreSQL.
 */
resultsRouter.get(
  '/domains/class/:classId',
  authenticateUser,
  requirePermission('assessments.view'),
  requireSchoolScope(),
  async (req: AuthenticatedRequest, res) => {
    try {
      const classId = req.params.classId;
      let targetSchoolId = ((req.query.school_id as string) || (req.query.schoolId as string) || '').trim();

      if (!req.user?.isSuperAdmin && !req.user?.isStateOfficer) {
        targetSchoolId = req.user?.schoolId || '';
        if (!targetSchoolId) {
          res.status(403).json({
            success: false,
            error: 'TENANT_CONTEXT_REQUIRED',
            message: 'User is not associated with an authorized school.',
          });
          return;
        }
      } else if (!targetSchoolId) {
        if (UUID_REGEX.test(classId)) {
          const classCheck = await query<{ school_id: string }>(
            'SELECT school_id FROM classes WHERE id = $1 LIMIT 1;',
            [classId]
          );
          if (!classCheck.rows[0]) {
            res.status(404).json({
              success: false,
              error: 'CLASS_NOT_FOUND',
              message: 'Class record not found.',
            });
            return;
          }
          targetSchoolId = classCheck.rows[0].school_id;
        } else {
          res.status(400).json({
            success: false,
            error: 'MISSING_SCHOOL_ID',
            message: 'school_id query parameter is required when querying class domain assessments by class name as a global authority.',
          });
          return;
        }
      }

      let termId = (req.query.term_id as string) || (req.query.termId as string);
      if (!termId) {
        const currentTermRes = await query<{ id: string }>(
          'SELECT id FROM academic_terms WHERE is_current = TRUE LIMIT 1;'
        );
        termId = currentTermRes.rows[0]?.id;
      }

      if (!termId) {
        res.status(400).json({
          success: false,
          error: 'MISSING_TERM',
          message: 'Active academic term could not be determined.',
        });
        return;
      }

      const progress = await reportCardRepository.getClassDomainAssessments(
        targetSchoolId,
        classId,
        termId
      );

      res.json({
        success: true,
        data: progress,
      });
    } catch (error: any) {
      const isNotFound = error.message?.includes('NOT_FOUND');
      const isMissingSchool = error.message?.includes('MISSING_SCHOOL_ID');
      const isViolation = error.message?.includes('VIOLATION') || error.message?.includes('UNAUTHORIZED');
      if (!isNotFound && !isMissingSchool) {
        console.error('[ResultsAPI] Failed to retrieve class domain assessments:', error);
      }
      res.status(isMissingSchool ? 400 : (isNotFound ? 404 : (isViolation ? 403 : 500))).json({
        success: false,
        error: isMissingSchool ? 'MISSING_SCHOOL_ID' : (isNotFound ? 'NOT_FOUND' : (isViolation ? 'ACCESS_DENIED' : 'INTERNAL_ERROR')),
        message: error.message || 'Failed to retrieve class domain assessments.',
      });
    }
  }
);

/**
 * GET /api/v1/results/domains/student/:studentId
 * Retrieves authoritative domain assessment for a specific student from PostgreSQL.
 */
resultsRouter.get(
  '/domains/student/:studentId',
  authenticateUser,
  requirePermission('results.view'),
  requireSchoolScope(),
  async (req: AuthenticatedRequest, res) => {
    try {
      const studentId = req.params.studentId;
      let targetSchoolId = ((req.query.school_id as string) || (req.query.schoolId as string) || '').trim();

      if (!req.user?.isSuperAdmin && !req.user?.isStateOfficer) {
        targetSchoolId = req.user?.schoolId || '';
      } else if (!targetSchoolId) {
        const stuCheck = UUID_REGEX.test(studentId)
          ? await query<{ school_id: string }>('SELECT school_id FROM students WHERE id = $1 LIMIT 1;', [studentId])
          : await query<{ school_id: string }>('SELECT school_id FROM students WHERE admission_number = $1 LIMIT 1;', [studentId]);
        if (!stuCheck.rows[0]) {
          res.status(404).json({
            success: false,
            error: 'STUDENT_NOT_FOUND',
            message: 'Student record not found.',
          });
          return;
        }
        targetSchoolId = stuCheck.rows[0].school_id;
      }

      // If user is a student, only allow own records
      if (req.user?.role === 'student') {
        const studentUserRes = await query<{ id: string }>(
          'SELECT id FROM students WHERE user_id = $1 OR id = $2 LIMIT 1;',
          [req.user.id, studentId]
        );
        if (!studentUserRes.rows[0] || studentUserRes.rows[0].id !== studentId) {
          res.status(403).json({
            success: false,
            error: 'ACCESS_DENIED',
            message: 'Students may only access their own domain assessment records.',
          });
          return;
        }
      }

      // If user is a parent, verify parent-student relationship
      if (req.user?.role === 'parent') {
        const { isLinked } = await parentRepository.verifyParentStudentRelationshipByUserId(
          req.user.id,
          studentId
        );
        if (!isLinked) {
          res.status(403).json({
            success: false,
            error: 'FORBIDDEN_RELATIONSHIP',
            message: 'You are not authorized to view domain assessments for this student.',
          });
          return;
        }
      }

      let termId = (req.query.term_id as string) || (req.query.termId as string);
      if (!termId) {
        const currentTermRes = await query<{ id: string }>(
          'SELECT id FROM academic_terms WHERE is_current = TRUE LIMIT 1;'
        );
        termId = currentTermRes.rows[0]?.id;
      }

      if (!termId) {
        res.status(400).json({
          success: false,
          error: 'MISSING_TERM',
          message: 'Active academic term could not be determined.',
        });
        return;
      }

      const domainData = await reportCardRepository.getStudentDomainAssessment(
        targetSchoolId,
        studentId,
        termId
      );

      res.json({
        success: true,
        data: domainData,
      });
    } catch (error: any) {
      console.error('[ResultsAPI] Failed to retrieve student domain assessment:', error);
      const isNotFound = error.message?.includes('NOT_FOUND');
      const isViolation = error.message?.includes('VIOLATION') || error.message?.includes('UNAUTHORIZED');
      res.status(isNotFound ? 404 : (isViolation ? 403 : 500)).json({
        success: false,
        error: isNotFound ? 'NOT_FOUND' : (isViolation ? 'ACCESS_DENIED' : 'INTERNAL_ERROR'),
        message: error.message || 'Failed to retrieve student domain assessment.',
      });
    }
  }
);

/**
 * POST /api/v1/results/domains/save
 * Server-authoritative domain assessment entry endpoint.
 */
resultsRouter.post(
  '/domains/save',
  authenticateUser,
  requirePermission('assessments.enter'),
  requireSchoolScope(),
  async (req: AuthenticatedRequest, res) => {
    try {
      const {
        studentId,
        classId,
        termId,
        affective,
        psychomotor,
        formTutorRemark,
        sportsMasterRemark,
        guidanceCounselorRemark,
        principalRemark,
        formTutorName,
        sportsMasterName,
        guidanceCounselorName,
        principalName,
        principalTitle,
        approvalStatus,
      } = req.body;

      if (!studentId) {
        res.status(400).json({
          success: false,
          error: 'MISSING_STUDENT_ID',
          message: 'studentId is required.',
        });
        return;
      }

      let schoolId = req.body.schoolId || req.body.school_id;
      if (!req.user?.isSuperAdmin && !req.user?.isStateOfficer) {
        schoolId = req.user?.schoolId || '';
      } else if (!schoolId) {
        const stuCheck = UUID_REGEX.test(studentId)
          ? await query<{ school_id: string }>('SELECT school_id FROM students WHERE id = $1 LIMIT 1;', [studentId])
          : await query<{ school_id: string }>('SELECT school_id FROM students WHERE admission_number = $1 LIMIT 1;', [studentId]);
        schoolId = stuCheck.rows[0]?.school_id || '';
      }

      if (!schoolId) {
        res.status(400).json({
          success: false,
          error: 'MISSING_SCHOOL_ID',
          message: 'schoolId is required.',
        });
        return;
      }

      let targetTermId = termId || (req.query.term_id as string);
      if (!targetTermId) {
        const currentTermRes = await query<{ id: string }>(
          'SELECT id FROM academic_terms WHERE is_current = TRUE LIMIT 1;'
        );
        targetTermId = currentTermRes.rows[0]?.id;
      }

      if (!targetTermId) {
        res.status(400).json({
          success: false,
          error: 'MISSING_TERM',
          message: 'Active academic term could not be determined.',
        });
        return;
      }

      const savedAssessment = await reportCardRepository.saveStudentDomainAssessment({
        schoolId,
        studentId,
        classId,
        termId: targetTermId,
        affective,
        psychomotor,
        formTutorRemark,
        sportsMasterRemark,
        guidanceCounselorRemark,
        principalRemark,
        formTutorName,
        sportsMasterName,
        guidanceCounselorName,
        principalName,
        principalTitle,
        approvalStatus,
        authenticatedUser: {
          id: req.user!.id,
          role: req.user!.role,
          schoolId: req.user!.schoolId || undefined,
          fullName: req.user!.fullName || 'Staff Member',
          isSuperAdmin: req.user!.isSuperAdmin,
          isStateOfficer: req.user!.isStateOfficer,
        },
      });

      res.json({
        success: true,
        message: 'Domain assessment saved successfully.',
        data: savedAssessment,
      });
    } catch (error: any) {
      console.error('[ResultsAPI] Failed to save domain assessment:', error);
      const isRatingError = error.message?.includes('INVALID_RATING') || error.message?.includes('INVALID_TRAIT');
      const isForbidden = error.message?.includes('FORBIDDEN') || error.message?.includes('UNAUTHORIZED') || error.message?.includes('VIOLATION');
      const isNotFound = error.message?.includes('NOT_FOUND');

      const statusCode = isRatingError ? 400 : (isForbidden ? 403 : (isNotFound ? 404 : 500));
      res.status(statusCode).json({
        success: false,
        error: isRatingError ? 'INVALID_RATING' : (isForbidden ? 'ACCESS_DENIED' : (isNotFound ? 'NOT_FOUND' : 'INTERNAL_ERROR')),
        message: error.message || 'Failed to save domain assessment.',
      });
    }
  }
);

/**
 * PUT /api/v1/results/domains/student/:studentId
 * Alternate RESTful endpoint to save domain assessment for a student.
 */
resultsRouter.put(
  '/domains/student/:studentId',
  authenticateUser,
  requirePermission('assessments.enter'),
  requireSchoolScope(),
  async (req: AuthenticatedRequest, res) => {
    try {
      const studentId = req.params.studentId;
      const {
        classId,
        termId,
        affective,
        psychomotor,
        formTutorRemark,
        sportsMasterRemark,
        guidanceCounselorRemark,
        principalRemark,
        formTutorName,
        sportsMasterName,
        guidanceCounselorName,
        principalName,
        principalTitle,
        approvalStatus,
      } = req.body;

      let schoolId = req.body.schoolId || req.body.school_id;
      if (!req.user?.isSuperAdmin && !req.user?.isStateOfficer) {
        schoolId = req.user?.schoolId || '';
      } else if (!schoolId) {
        const stuCheck = UUID_REGEX.test(studentId)
          ? await query<{ school_id: string }>('SELECT school_id FROM students WHERE id = $1 LIMIT 1;', [studentId])
          : await query<{ school_id: string }>('SELECT school_id FROM students WHERE admission_number = $1 LIMIT 1;', [studentId]);
        schoolId = stuCheck.rows[0]?.school_id || '';
      }

      if (!schoolId) {
        res.status(400).json({
          success: false,
          error: 'MISSING_SCHOOL_ID',
          message: 'schoolId is required.',
        });
        return;
      }

      let targetTermId = termId || (req.query.term_id as string);
      if (!targetTermId) {
        const currentTermRes = await query<{ id: string }>(
          'SELECT id FROM academic_terms WHERE is_current = TRUE LIMIT 1;'
        );
        targetTermId = currentTermRes.rows[0]?.id;
      }

      if (!targetTermId) {
        res.status(400).json({
          success: false,
          error: 'MISSING_TERM',
          message: 'Active academic term could not be determined.',
        });
        return;
      }

      const savedAssessment = await reportCardRepository.saveStudentDomainAssessment({
        schoolId,
        studentId,
        classId,
        termId: targetTermId,
        affective,
        psychomotor,
        formTutorRemark,
        sportsMasterRemark,
        guidanceCounselorRemark,
        principalRemark,
        formTutorName,
        sportsMasterName,
        guidanceCounselorName,
        principalName,
        principalTitle,
        approvalStatus,
        authenticatedUser: {
          id: req.user!.id,
          role: req.user!.role,
          schoolId: req.user!.schoolId || undefined,
          fullName: req.user!.fullName || 'Staff Member',
          isSuperAdmin: req.user!.isSuperAdmin,
          isStateOfficer: req.user!.isStateOfficer,
        },
      });

      res.json({
        success: true,
        message: 'Domain assessment saved successfully.',
        data: savedAssessment,
      });
    } catch (error: any) {
      console.error('[ResultsAPI] Failed to update domain assessment:', error);
      const isRatingError = error.message?.includes('INVALID_RATING') || error.message?.includes('INVALID_TRAIT');
      const isForbidden = error.message?.includes('FORBIDDEN') || error.message?.includes('UNAUTHORIZED') || error.message?.includes('VIOLATION');
      const isNotFound = error.message?.includes('NOT_FOUND');

      const statusCode = isRatingError ? 400 : (isForbidden ? 403 : (isNotFound ? 404 : 500));
      res.status(statusCode).json({
        success: false,
        error: isRatingError ? 'INVALID_RATING' : (isForbidden ? 'ACCESS_DENIED' : (isNotFound ? 'NOT_FOUND' : 'INTERNAL_ERROR')),
        message: error.message || 'Failed to update domain assessment.',
      });
    }
  }
);

