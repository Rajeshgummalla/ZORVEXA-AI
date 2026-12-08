import crypto from 'node:crypto';
import path from 'node:path';
import mongoose from 'mongoose';
import JSZip from 'jszip';
import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS, PLAN_TIERS, REVIEW_TYPES, USAGE_FEATURES, USER_ROLES } from '@devcrew/shared-types';
import { authenticate, requirePermission } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  converseAiBuilder,
  generateAiProject,
  iterateAiProject,
  openAiBuilderStream,
  verifyAiProject,
} from '../../integrations/aiEngine.client.js';
import {
  assertOrgMembership,
  ensureDefaultOrganization,
  getUserOrganizationIds,
} from '../organizations/organizations.service.js';
import { Project } from '../projects/project.model.js';
import { Repository } from '../repositories/repository.model.js';
import { createReview } from '../reviews/reviews.service.js';
import { GeneratedProject } from './generatedProject.model.js';
import { recordAuditLog } from '../audit/audit.service.js';
import {
  assertProjectQuotaAvailable,
  releaseUsageQuota,
  reserveUsageQuota,
} from '../subscriptions/usage.service.js';
import { successResponse } from '../../utils/apiResponse.js';
import { AppError } from '../../utils/appError.js';

const router = Router();

const buildIdParamSchema = z.object({
  id: z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid build ID'),
});

const generateBodySchema = z.object({
  prompt: z.string().trim().min(3, 'Describe the project you want to build').max(4000),
  projectName: z.string().trim().max(100).optional().default(''),
  stack: z
    .enum(['auto', 'mern', 'fastapi', 'react', 'node_api', 'python_cli'])
    .optional()
    .default('auto'),
});

const chatBodySchema = z.object({
  message: z.string().trim().min(2, 'Enter a follow-up instruction').max(4000),
});

const converseBodySchema = z.object({
  message: z.string().trim().min(1, 'Enter a message').max(6000),
  projectId: z
    .string()
    .refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid build ID')
    .nullable()
    .optional(),
  projectName: z.string().trim().max(100).optional().default(''),
  stack: z
    .enum(['auto', 'mern', 'fastapi', 'react', 'node_api', 'python_cli'])
    .optional()
    .default('auto'),
});

function deriveSessionTitle(text) {
  const clean = String(text || '').trim().replace(/\s+/g, ' ');
  return clean.slice(0, 54) || 'ZORVEXA Chat';
}

async function prepareBuilderContext(user, body) {
  let doc = null;
  if (body.projectId) {
    doc = await GeneratedProject.findById(body.projectId);
    if (!doc) {
      throw new AppError('Generated project not found', 404, 'GENERATED_PROJECT_NOT_FOUND');
    }
    await assertOrgMembership(doc.organizationId, user);
  }

  const org = doc ? null : await ensureDefaultOrganization(user);
  const buildId = doc ? String(doc._id) : crypto.randomUUID();
  const payload = {
    build_id: buildId,
    message: body.message,
    project_name: body.projectName || '',
    stack: body.stack || 'auto',
    has_active_project: Boolean(doc && (doc.files || []).length > 0),
    current_title: doc?.title || '',
    current_stack: doc?.stack || body.stack || 'auto',
    current_files: (doc?.files || []).slice(0, 40).map((f) => ({
      path: f.path,
      language: f.language || 'text',
      content: f.content || '',
      summary: f.summary || '',
    })),
    chat_history: (doc?.messages || []).slice(-16).map((m) => ({
      role: m.role,
      content: m.content,
    })),
  };

  return { doc, org, payload };
}

async function persistBuilderTurn({ user, doc, org, message, requestedStack, aiResult }) {
  const userMsg = {
    role: 'user',
    content: message,
    createdAt: new Date(),
  };
  const assistantMsg = {
    role: 'assistant',
    content: aiResult.assistant_reply || 'Completed request.',
    intent: aiResult.intent || '',
    action: aiResult.action || 'chat_reply',
    filesModified: Boolean(aiResult.files_modified),
    steps: aiResult.steps || [],
    changedFiles: aiResult.changed_files || [],
    suggestions: aiResult.suggestions || [],
    agentActivities: aiResult.agent_activities || [],
    auditFindings: aiResult.audit_findings || [],
    auditSummary: aiResult.audit_summary || null,
    createdAt: new Date(),
  };

  if (!doc) {
    const isProjectCreated = Boolean(aiResult.files_modified && (aiResult.files || []).length > 0);
    const created = await GeneratedProject.create({
      organizationId: org._id,
      createdBy: user.id,
      title: aiResult.title || (isProjectCreated ? 'ZORVEXA Project' : deriveSessionTitle(message)),
      prompt: message,
      stack: aiResult.stack || (isProjectCreated ? requestedStack : 'chat'),
      generationMode:
        aiResult.generation_mode === 'llm_project_architect' ||
        aiResult.generation_mode === 'deterministic_template_scaffold'
          ? aiResult.generation_mode
          : 'conversational',
      architectureSummary: aiResult.architecture_summary || '',
      setupCommands: aiResult.setup_commands || [],
      files: isProjectCreated
        ? (aiResult.files || []).map((f) => ({
            path: f.path,
            language: f.language || 'text',
            content: f.content || '',
            summary: f.summary || '',
          }))
        : [],
      messages: [userMsg, assistantMsg],
      tokenUsage: {
        promptTokens: aiResult.token_usage?.prompt_tokens || 0,
        completionTokens: aiResult.token_usage?.completion_tokens || 0,
        totalTokens: aiResult.token_usage?.total_tokens || 0,
      },
      warnings: aiResult.warnings || [],
      validation: mapValidationPayload(aiResult.validation),
    });
    return created;
  }

  if (aiResult.files_modified) {
    if (aiResult.title) doc.title = aiResult.title;
    if (aiResult.stack) doc.stack = aiResult.stack;
    if (
      aiResult.generation_mode === 'llm_project_architect' ||
      aiResult.generation_mode === 'deterministic_template_scaffold'
    ) {
      doc.generationMode = aiResult.generation_mode;
    }
    if (aiResult.architecture_summary) {
      doc.architectureSummary = aiResult.architecture_summary;
    }
    if (aiResult.setup_commands?.length) {
      doc.setupCommands = aiResult.setup_commands;
    }
    doc.files = (aiResult.files || []).map((f) => ({
      path: f.path,
      language: f.language || 'text',
      content: f.content || '',
      summary: f.summary || '',
    }));
    doc.warnings = aiResult.warnings || [];
    doc.validation = mapValidationPayload(aiResult.validation);
    doc.lastVerification = null;
  }

  doc.messages.push(userMsg, assistantMsg);
  doc.tokenUsage = {
    promptTokens: (doc.tokenUsage?.promptTokens || 0) + (aiResult.token_usage?.prompt_tokens || 0),
    completionTokens:
      (doc.tokenUsage?.completionTokens || 0) + (aiResult.token_usage?.completion_tokens || 0),
    totalTokens: (doc.tokenUsage?.totalTokens || 0) + (aiResult.token_usage?.total_tokens || 0),
  };

  await doc.save();
  return doc;
}

function slugify(value) {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 48) || 'zorvexa-project'
  );
}

function sanitizeZipEntryPath(rawPath) {
  const cleaned = path.posix.normalize(String(rawPath || '').replace(/\\/g, '/').trim().replace(/^\/+/, ''));
  if (!cleaned || cleaned === '.' || cleaned.startsWith('..') || cleaned.includes('/../') || cleaned.includes(':')) {
    return null;
  }
  return cleaned;
}

function mapValidationPayload(validation) {
  if (!validation) {
    return { valid: true, errorsCount: 0, warningsCount: 0, issues: [] };
  }
  return {
    valid: Boolean(validation.valid),
    errorsCount: Number(validation.errors_count || 0),
    warningsCount: Number(validation.warnings_count || 0),
    issues: (validation.issues || []).map((issue) => ({
      severity: issue.severity || 'warning',
      filePath: issue.file_path || '',
      line: issue.line ?? null,
      code: issue.code || '',
      message: issue.message || '',
    })),
  };
}

router.use(authenticate);

router.post(
  '/converse',
  requirePermission(PERMISSIONS.PROJECTS_WRITE),
  validateRequest({ body: converseBodySchema }),
  async (req, res, next) => {
    let reservation = null;
    try {
      const controller = new AbortController();
      req.on('close', () => controller.abort());
      const { doc, org, payload } = await prepareBuilderContext(req.user, req.body);
      reservation = await reserveUsageQuota(req.user.id, USAGE_FEATURES.CODE_GENERATIONS, {
        idempotencyKey: req.get('x-idempotency-key') || null,
        requiredPlan: PLAN_TIERS.PRO,
      });
      const aiResult = await converseAiBuilder(payload, { signal: controller.signal });
      const saved = await persistBuilderTurn({
        user: req.user,
        doc,
        org,
        message: req.body.message,
        requestedStack: req.body.stack || 'auto',
        aiResult,
      });

      return successResponse(res, {
        statusCode: doc ? 200 : 201,
        message: 'Builder response generated',
        data: {
          project: saved.toJSON(),
          turn: aiResult,
        },
      });
    } catch (error) {
      await releaseUsageQuota(reservation);
      return next(error);
    }
  }
);

router.post(
  '/stream',
  requirePermission(PERMISSIONS.PROJECTS_WRITE),
  validateRequest({ body: converseBodySchema }),
  async (req, res) => {
    const controller = new AbortController();
    let clientClosed = false;
    let reservation = null;
    let completed = false;

    req.on('close', () => {
      clientClosed = true;
      controller.abort();
    });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (event, data) => {
      if (clientClosed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const { doc, org, payload } = await prepareBuilderContext(req.user, req.body);
      reservation = await reserveUsageQuota(req.user.id, USAGE_FEATURES.CODE_GENERATIONS, {
        idempotencyKey: req.get('x-idempotency-key') || null,
        requiredPlan: PLAN_TIERS.PRO,
      });
      const stream = await openAiBuilderStream(payload, { signal: controller.signal });

      let buffer = '';
      let streamFailed = false;

      const processFrame = async (frame) => {
        const lines = frame.split('\n');
        let eventName = 'message';
        const dataLines = [];
        for (const line of lines) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        if (dataLines.length === 0) return;

        let parsed;
        try {
          parsed = JSON.parse(dataLines.join('\n'));
        } catch {
          return;
        }

        if (eventName === 'error') {
          streamFailed = true;
          await releaseUsageQuota(reservation);
          writeEvent('error', parsed);
          return;
        }

        if (eventName === 'done') {
          if (streamFailed || clientClosed) return;
          const saved = await persistBuilderTurn({
            user: req.user,
            doc,
            org,
            message: req.body.message,
            requestedStack: req.body.stack || 'auto',
            aiResult: parsed,
          });
          completed = true;
          writeEvent('done', {
            project: saved.toJSON(),
            turn: parsed,
          });
          return;
        }

        writeEvent(eventName, parsed);
      };

      for await (const chunk of stream) {
        if (clientClosed) break;
        buffer += chunk.toString('utf8').replace(/\r\n/g, '\n');
        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';
        for (const frame of frames) {
          await processFrame(frame);
        }
      }

      if (buffer.trim() && !clientClosed) {
        await processFrame(buffer.trim());
      }
      if (!completed) {
        await releaseUsageQuota(reservation);
      }
      if (!res.writableEnded) res.end();
    } catch (error) {
      if (!completed) {
        await releaseUsageQuota(reservation);
      }
      if (!clientClosed) {
        writeEvent('error', {
          statusCode: error.statusCode || 503,
          code: error.code || 'BUILDER_STREAM_FAILED',
          message: error.message || 'ZORVEXA AI failed to process request',
          details: error.details || null,
        });
      }
      if (!res.writableEnded) res.end();
    }
  }
);

router.get('/', requirePermission(PERMISSIONS.PROJECTS_READ), async (req, res, next) => {
  try {
    const filter = {};
    if (req.user.role !== USER_ROLES.ADMIN) {
      const orgIds = await getUserOrganizationIds(req.user.id);
      filter.organizationId = { $in: orgIds };
    }

    const items = await GeneratedProject.find(filter)
      .select('-files.content')
      .sort({ createdAt: -1 })
      .limit(30);

    return successResponse(res, {
      statusCode: 200,
      message: 'Generated projects retrieved',
      data: items.map((item) => {
        const json = item.toJSON();
        json.fileCount = json.files?.length || 0;
        return json;
      }),
    });
  } catch (error) {
    return next(error);
  }
});

router.post(
  '/generate',
  requirePermission(PERMISSIONS.PROJECTS_WRITE),
  validateRequest({ body: generateBodySchema }),
  async (req, res, next) => {
    let reservation = null;
    try {
      const org = await ensureDefaultOrganization(req.user);
      const buildId = crypto.randomUUID();
      reservation = await reserveUsageQuota(req.user.id, USAGE_FEATURES.CODE_GENERATIONS, {
        idempotencyKey: req.get('x-idempotency-key') || null,
        requiredPlan: PLAN_TIERS.PRO,
      });

      const aiResult = await generateAiProject({
        build_id: buildId,
        prompt: req.body.prompt,
        project_name: req.body.projectName,
        stack: req.body.stack,
      });

      const created = await GeneratedProject.create({
        organizationId: org._id,
        createdBy: req.user.id,
        title: aiResult.title,
        prompt: req.body.prompt,
        stack: aiResult.stack,
        generationMode: aiResult.generation_mode,
        architectureSummary: aiResult.architecture_summary,
        setupCommands: aiResult.setup_commands || [],
        files: (aiResult.files || []).map((f) => ({
          path: f.path,
          language: f.language || 'text',
          content: f.content || '',
          summary: f.summary || '',
        })),
        messages: [
          {
            role: 'user',
            content: req.body.prompt,
            createdAt: new Date(),
          },
          {
            role: 'assistant',
            content: aiResult.assistant_reply || aiResult.architecture_summary,
            steps: aiResult.steps || [],
            changedFiles: aiResult.changed_files || [],
            createdAt: new Date(),
          },
        ],
        tokenUsage: {
          promptTokens: aiResult.token_usage?.prompt_tokens || 0,
          completionTokens: aiResult.token_usage?.completion_tokens || 0,
          totalTokens: aiResult.token_usage?.total_tokens || 0,
        },
        warnings: aiResult.warnings || [],
        validation: mapValidationPayload(aiResult.validation),
      });

      await recordAuditLog({
        actorId: req.user.id,
        action: 'builder.project_generated',
        resourceType: 'generated_project',
        resourceId: created._id,
        status: 'success',
        ipAddress: req.ip || '',
        userAgent: req.get('user-agent') || '',
        metadata: {
          stack: created.stack,
          generationMode: created.generationMode,
          fileCount: created.files.length,
        },
      });

      return successResponse(res, {
        statusCode: 201,
        message: 'Project generated successfully',
        data: { project: created.toJSON() },
      });
    } catch (error) {
      await releaseUsageQuota(reservation);
      return next(error);
    }
  }
);

router.post(
  '/:id/chat',
  requirePermission(PERMISSIONS.PROJECTS_WRITE),
  validateRequest({ params: buildIdParamSchema, body: chatBodySchema }),
  async (req, res, next) => {
    let reservation = null;
    try {
      const doc = await GeneratedProject.findById(req.params.id);
      if (!doc) {
        return next(new AppError('Generated project not found', 404, 'GENERATED_PROJECT_NOT_FOUND'));
      }
      await assertOrgMembership(doc.organizationId, req.user);
      reservation = await reserveUsageQuota(req.user.id, USAGE_FEATURES.CODE_GENERATIONS, {
        idempotencyKey: req.get('x-idempotency-key') || null,
        requiredPlan: PLAN_TIERS.PRO,
      });

      const aiResult = await iterateAiProject({
        build_id: String(doc._id),
        instruction: req.body.message,
        current_title: doc.title,
        current_stack: doc.stack,
        current_files: (doc.files || []).map((f) => ({
          path: f.path,
          language: f.language || 'text',
          content: f.content || '',
          summary: f.summary || '',
        })),
        chat_history: (doc.messages || []).slice(-10).map((m) => ({
          role: m.role,
          content: m.content,
        })),
      });

      doc.title = aiResult.title || doc.title;
      doc.stack = aiResult.stack || doc.stack;
      doc.generationMode = aiResult.generation_mode;
      doc.architectureSummary = aiResult.architecture_summary || doc.architectureSummary;
      if (aiResult.setup_commands?.length) {
        doc.setupCommands = aiResult.setup_commands;
      }
      doc.files = (aiResult.files || []).map((f) => ({
        path: f.path,
        language: f.language || 'text',
        content: f.content || '',
        summary: f.summary || '',
      }));

      doc.messages.push(
        {
          role: 'user',
          content: req.body.message,
          createdAt: new Date(),
        },
        {
          role: 'assistant',
          content: aiResult.assistant_reply || 'Updated workspace files.',
          steps: aiResult.steps || [],
          changedFiles: aiResult.changed_files || [],
          createdAt: new Date(),
        }
      );

      doc.tokenUsage = {
        promptTokens: (doc.tokenUsage?.promptTokens || 0) + (aiResult.token_usage?.prompt_tokens || 0),
        completionTokens:
          (doc.tokenUsage?.completionTokens || 0) + (aiResult.token_usage?.completion_tokens || 0),
        totalTokens: (doc.tokenUsage?.totalTokens || 0) + (aiResult.token_usage?.total_tokens || 0),
      };
      doc.warnings = aiResult.warnings || [];
      doc.validation = mapValidationPayload(aiResult.validation);
      doc.lastVerification = null;

      await doc.save();

      return successResponse(res, {
        statusCode: 200,
        message: 'Project updated by ZORVEXA AI agent',
        data: { project: doc.toJSON() },
      });
    } catch (error) {
      await releaseUsageQuota(reservation);
      return next(error);
    }
  }
);

router.get(
  '/:id',
  requirePermission(PERMISSIONS.PROJECTS_READ),
  validateRequest({ params: buildIdParamSchema }),
  async (req, res, next) => {
    try {
      const doc = await GeneratedProject.findById(req.params.id);
      if (!doc) {
        return next(new AppError('Generated project not found', 404, 'GENERATED_PROJECT_NOT_FOUND'));
      }
      await assertOrgMembership(doc.organizationId, req.user);

      return successResponse(res, {
        statusCode: 200,
        message: 'Generated project retrieved',
        data: { project: doc.toJSON() },
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.get(
  '/:id/download',
  requirePermission(PERMISSIONS.PROJECTS_READ),
  validateRequest({ params: buildIdParamSchema }),
  async (req, res, next) => {
    try {
      const doc = await GeneratedProject.findById(req.params.id);
      if (!doc) {
        return next(new AppError('Generated project not found', 404, 'GENERATED_PROJECT_NOT_FOUND'));
      }
      await assertOrgMembership(doc.organizationId, req.user);

      const zip = new JSZip();
      for (const file of doc.files || []) {
        const safePath = sanitizeZipEntryPath(file.path);
        if (safePath) {
          zip.file(safePath, file.content || '');
        }
      }

      const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      const filename = `${slugify(doc.title)}.zip`;

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.status(200).send(buffer);
    } catch (error) {
      return next(error);
    }
  }
);

router.post(
  '/:id/verify',
  requirePermission(PERMISSIONS.PROJECTS_WRITE),
  validateRequest({ params: buildIdParamSchema }),
  async (req, res, next) => {
    try {
      const doc = await GeneratedProject.findById(req.params.id);
      if (!doc) {
        return next(new AppError('Generated project not found', 404, 'GENERATED_PROJECT_NOT_FOUND'));
      }
      await assertOrgMembership(doc.organizationId, req.user);

      // Generated code is NEVER executed on the Express API process; delegate to isolated sandbox runner
      const verifyResult = await verifyAiProject({
        build_id: String(doc._id),
        stack: doc.stack || 'auto',
        files: (doc.files || []).slice(0, 60).map((f) => ({
          path: f.path,
          language: f.language || 'text',
          content: String(f.content || '').slice(0, 180000),
          summary: f.summary || '',
        })),
      });

      const formattedVerification = {
        overallStatus: verifyResult.overall_status,
        isolationMode: verifyResult.isolation_mode,
        verifiedAt: new Date().toISOString(),
        checks: (verifyResult.checks || []).map((c) => ({
          name: c.name,
          status: c.status,
          exitCode: c.exit_code ?? null,
          durationMs: c.duration_ms || 0,
          stdout: c.stdout || '',
          stderr: c.stderr || '',
          summary: c.summary || '',
        })),
        validation: mapValidationPayload(verifyResult.validation),
      };

      doc.validation = formattedVerification.validation;
      doc.lastVerification = formattedVerification;
      await doc.save();

      return successResponse(res, {
        statusCode: 200,
        message: 'Project verification completed in isolated sandbox',
        data: { verification: formattedVerification },
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.post(
  '/:id/review',
  requirePermission(PERMISSIONS.REVIEWS_EXECUTE),
  validateRequest({ params: buildIdParamSchema }),
  async (req, res, next) => {
    try {
      const doc = await GeneratedProject.findById(req.params.id);
      if (!doc) {
        return next(new AppError('Generated project not found', 404, 'GENERATED_PROJECT_NOT_FOUND'));
      }
      await assertOrgMembership(doc.organizationId, req.user);

      let project = doc.linkedProjectId ? await Project.findById(doc.linkedProjectId) : null;
      if (!project) {
        await assertProjectQuotaAvailable(req.user.id, doc.organizationId);
        project = await Project.create({
          organizationId: doc.organizationId,
          name: doc.title,
          slug: `${slugify(doc.title)}-${crypto.randomBytes(2).toString('hex')}`,
          description: doc.architectureSummary || doc.prompt.slice(0, 200),
          defaultBranch: 'main',
          createdBy: req.user.id,
        });
      }

      const fullName = `ai-builder/${slugify(doc.title)}-${String(doc._id).slice(-4)}`;
      let repository = await Repository.findOne({ projectId: project._id, fullName });
      if (!repository) {
        repository = await Repository.create({
          projectId: project._id,
          organizationId: doc.organizationId,
          name: slugify(doc.title),
          fullName,
          provider: 'snapshot',
          defaultBranch: 'main',
          isPrivate: true,
          metadata: {
            language: doc.stack,
            description: doc.architectureSummary,
          },
          createdBy: req.user.id,
        });
      }

      const allFiles = doc.files || [];
      const boundedFiles = allFiles.slice(0, 40).map((f) => ({
        path: f.path,
        content: String(f.content || '').slice(0, 180000),
      }));
      const truncationNote =
        allFiles.length > 40 ? ` (Note: truncated from ${allFiles.length} to 40 files)` : '';

      const review = await createReview(
        req.user,
        {
          repositoryId: String(repository._id),
          reviewType: REVIEW_TYPES.FULL,
          branch: 'main',
          customInstructions: `Audit AI-generated project: ${doc.prompt}${truncationNote}`,
          files: boundedFiles,
        },
        {
          ipAddress: req.ip || '',
          userAgent: req.get('user-agent') || '',
        }
      );

      doc.linkedProjectId = project._id;
      doc.linkedReviewId = review.id;
      await doc.save();

      return successResponse(res, {
        statusCode: 201,
        message: 'Multi-agent review started for generated project',
        data: {
          reviewId: review.id,
          projectId: String(project._id),
          repositoryId: String(repository._id),
        },
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.delete(
  '/:id',
  requirePermission(PERMISSIONS.PROJECTS_WRITE),
  validateRequest({ params: buildIdParamSchema }),
  async (req, res, next) => {
    try {
      const doc = await GeneratedProject.findById(req.params.id);
      if (!doc) {
        return next(new AppError('Generated project not found', 404, 'GENERATED_PROJECT_NOT_FOUND'));
      }
      await assertOrgMembership(doc.organizationId, req.user);
      await doc.deleteOne();

      return successResponse(res, {
        statusCode: 200,
        message: 'Generated project deleted',
        data: { deleted: true, id: req.params.id },
      });
    } catch (error) {
      return next(error);
    }
  }
);

export default router;
