import { jest } from '@jest/globals';
import mongoose from 'mongoose';
import { UnrecoverableError } from 'bullmq';
import { REVIEW_STATUS, USER_ROLES } from '@devcrew/shared-types';
import {
  createReviewSubscribeHandler,
  createReviewUnsubscribeHandler,
  createSocketAuthMiddleware,
} from '../src/sockets/index.js';
import { signAccessToken } from '../src/utils/authTokens.js';
import {
  createReviewProcessor,
  reconcileStaleReviews,
} from '../src/workers/review.worker.js';

describe('Phase 2-4 Security & Reliability: Socket.IO AuthZ, BullMQ Retries, Recovery & Durable Review State', () => {
  const orgA = new mongoose.Types.ObjectId();
  const orgB = new mongoose.Types.ObjectId();
  const reviewIdA = new mongoose.Types.ObjectId();
  const reviewIdB = new mongoose.Types.ObjectId();
  const repoIdA = new mongoose.Types.ObjectId();
  const projectIdA = new mongoose.Types.ObjectId();

  const ownerId = new mongoose.Types.ObjectId();
  const orgAdminId = new mongoose.Types.ObjectId();
  const devId = new mongoose.Types.ObjectId();
  const viewerId = new mongoose.Types.ObjectId();
  const outsiderId = new mongoose.Types.ObjectId();
  const revokedId = new mongoose.Types.ObjectId();
  const disabledId = new mongoose.Types.ObjectId();

  function buildSocketDeps() {
    const users = [
      { _id: ownerId, id: String(ownerId), role: USER_ROLES.DEVELOPER, isActive: true },
      { _id: orgAdminId, id: String(orgAdminId), role: USER_ROLES.ADMIN, isActive: true },
      { _id: devId, id: String(devId), role: USER_ROLES.DEVELOPER, isActive: true },
      { _id: viewerId, id: String(viewerId), role: USER_ROLES.VIEWER, isActive: true },
      { _id: outsiderId, id: String(outsiderId), role: USER_ROLES.DEVELOPER, isActive: true },
      { _id: revokedId, id: String(revokedId), role: USER_ROLES.DEVELOPER, isActive: true },
      { _id: disabledId, id: String(disabledId), role: USER_ROLES.DEVELOPER, isActive: false },
    ];
    const reviews = [
      { _id: reviewIdA, organizationId: orgA, requestedBy: ownerId },
      { _id: reviewIdB, organizationId: orgB, requestedBy: outsiderId },
    ];
    const memberships = [
      { organizationId: orgA, userId: ownerId, role: USER_ROLES.DEVELOPER },
      { organizationId: orgA, userId: devId, role: USER_ROLES.DEVELOPER },
      { organizationId: orgA, userId: viewerId, role: USER_ROLES.VIEWER },
      { organizationId: orgB, userId: outsiderId, role: USER_ROLES.DEVELOPER },
      // revokedId membership intentionally absent (revoked)
    ];

    const userModel = {
      async findById(id) {
        return users.find((u) => String(u._id) === String(id)) || null;
      },
    };
    const reviewModel = {
      async findById(id) {
        return reviews.find((r) => String(r._id) === String(id)) || null;
      },
    };
    const membershipModel = {
      async findOne({ organizationId, userId }) {
        return (
          memberships.find(
            (m) => String(m.organizationId) === String(organizationId) && String(m.userId) === String(userId)
          ) || null
        );
      },
    };

    return { users, reviews, memberships, userModel, reviewModel, membershipModel };
  }

  function makeSocket(user) {
    const joined = new Set();
    const emitted = [];
    return {
      id: `sock-${String(user?.id || 'anon')}`,
      user: user ? { id: String(user._id), role: user.role } : null,
      joined,
      emitted,
      async join(room) {
        joined.add(room);
      },
      async leave(room) {
        joined.delete(room);
      },
      emit(event, payload) {
        emitted.push({ event, payload });
      },
    };
  }

  test('Socket.IO authZ enforces handshake active user & all 8 review:subscribe scenarios', async () => {
    const deps = buildSocketDeps();
    const authMw = createSocketAuthMiddleware({ userModel: deps.userModel });
    const subscribe = createReviewSubscribeHandler(deps);
    const unsubscribe = createReviewUnsubscribeHandler();

    // Handshake: valid user passes; disabled user fails
    const validToken = signAccessToken({ _id: ownerId, role: USER_ROLES.DEVELOPER });
    const disabledToken = signAccessToken({ _id: disabledId, role: USER_ROLES.DEVELOPER });
    const nextOk = jest.fn();
    await authMw({ handshake: { auth: { token: validToken } } }, nextOk);
    expect(nextOk).toHaveBeenCalledWith();

    const nextDisabled = jest.fn();
    await authMw({ handshake: { auth: { token: disabledToken } } }, nextDisabled);
    expect(nextDisabled.mock.calls[0][0]).toBeInstanceOf(Error);

    // 1. Review owner subscribes
    const sOwner = makeSocket(deps.users[0]);
    const r1 = await subscribe(sOwner, String(reviewIdA));
    expect(r1).toEqual({ ok: true, reviewId: String(reviewIdA) });
    expect(sOwner.joined.has(`review:${String(reviewIdA)}`)).toBe(true);

    // 2. Organization admin subscribes
    const sAdmin = makeSocket(deps.users[1]);
    expect((await subscribe(sAdmin, String(reviewIdA))).ok).toBe(true);

    // 3. Authorized developer subscribes
    const sDev = makeSocket(deps.users[2]);
    expect((await subscribe(sDev, String(reviewIdA))).ok).toBe(true);

    // 4. Unauthenticated socket is rejected
    const sAnon = makeSocket(null);
    const rAnon = await subscribe(sAnon, String(reviewIdA));
    expect(rAnon.ok).toBe(false);
    expect(rAnon.code).toBe('UNAUTHORIZED');
    expect(sAnon.joined.size).toBe(0);

    // 5. Viewer can read (REVIEWS_READ) and subscribe safely; unknown role without permission is rejected
    const sViewer = makeSocket(deps.users[3]);
    expect((await subscribe(sViewer, String(reviewIdA))).ok).toBe(true);
    const customNoPermId = new mongoose.Types.ObjectId();
    deps.users.push({ _id: customNoPermId, id: String(customNoPermId), role: 'guest', isActive: true });
    const sGuest = makeSocket({ _id: customNoPermId, role: 'guest' });
    const rGuest = await subscribe(sGuest, String(reviewIdA));
    expect(rGuest.ok).toBe(false);
    expect(rGuest.code).toBe('FORBIDDEN');

    // 6. Invalid review ID rejected
    const rInvalid = await subscribe(sOwner, 'not-an-object-id');
    expect(rInvalid.ok).toBe(false);
    expect(rInvalid.code).toBe('INVALID_REVIEW_ID');

    // 7. Cross-organization review blocked
    const rCrossOrg = await subscribe(sOwner, String(reviewIdB));
    expect(rCrossOrg.ok).toBe(false);
    expect(rCrossOrg.code).toBe('FORBIDDEN');
    expect(sOwner.joined.has(`review:${String(reviewIdB)}`)).toBe(false);

    // 8. Revoked membership blocked; unsubscribe leaves safely
    const sRevoked = makeSocket(deps.users[5]);
    const rRevoked = await subscribe(sRevoked, String(reviewIdA));
    expect(rRevoked.ok).toBe(false);
    expect(rRevoked.code).toBe('FORBIDDEN');

    await unsubscribe(sOwner, String(reviewIdA));
    expect(sOwner.joined.has(`review:${String(reviewIdA)}`)).toBe(false);
  });

  function buildWorkerHarness() {
    const reservation = {
      reserved: true,
      userId: String(ownerId),
      subscriptionId: 'sub_1',
      feature: 'agent_audits',
      billingPeriod: '2026-12',
      amount: 1,
      released: false,
    };

    const reviewDoc = {
      _id: reviewIdA,
      organizationId: orgA,
      projectId: projectIdA,
      repositoryId: repoIdA,
      requestedBy: ownerId,
      reviewType: 'full',
      branch: 'main',
      commitSha: '',
      customInstructions: '',
      status: REVIEW_STATUS.QUEUED,
      progress: 5,
      currentStage: 'queued',
      retryCount: 0,
      jobId: `review-${String(reviewIdA)}`,
      lastHeartbeatAt: new Date(),
      filesSnapshot: [{ path: 'src/app.js', content: 'const x = 1;', size: 12 }],
      quotaReservation: { ...reservation },
    };

    let repoExists = true;
    const findingsStore = [];
    const dlqItems = [];
    const releasedCalls = [];
    const auditCalls = [];

    function applyUpdate(doc, update) {
      if (update?.$set) {
        for (const [k, v] of Object.entries(update.$set)) {
          if (k === 'quotaReservation.released') {
            if (doc.quotaReservation) doc.quotaReservation.released = v;
          } else {
            doc[k] = v;
          }
        }
      }
    }

    function matches(doc, query) {
      if (query._id && String(doc._id) !== String(query._id)) return false;
      if (query.status?.$nin && query.status.$nin.includes(doc.status)) return false;
      if (query.status?.$in && !query.status.$in.includes(doc.status)) return false;
      if (query.status && typeof query.status === 'string' && doc.status !== query.status) return false;
      if (query['quotaReservation.reserved'] === true && !doc.quotaReservation?.reserved) return false;
      if (query['quotaReservation.released']?.$ne === true && doc.quotaReservation?.released === true) return false;
      return true;
    }

    const reviewModel = {
      findById(id) {
        const hit = String(id) === String(reviewDoc._id) ? { ...reviewDoc } : null;
        const p = Promise.resolve(hit);
        p.select = () => p;
        return p;
      },
      findOneAndUpdate(query, update, opts = {}) {
        if (!matches(reviewDoc, query)) {
          const empty = Promise.resolve(null);
          empty.select = () => empty;
          return empty;
        }
        const before = JSON.parse(JSON.stringify(reviewDoc));
        applyUpdate(reviewDoc, update);
        const result = opts.new ? { ...reviewDoc } : before;
        const p = Promise.resolve(result);
        p.select = () => p;
        return p;
      },
      async updateOne(query, update) {
        if (!matches(reviewDoc, query)) return { modifiedCount: 0 };
        applyUpdate(reviewDoc, update);
        return { modifiedCount: 1 };
      },
    };

    const repositoryModel = {
      findById() {
        const hit = repoExists ? { _id: repoIdA, fullName: 'org/repo', defaultBranch: 'main' } : null;
        const p = Promise.resolve(hit);
        p.select = () => p;
        return p;
      },
    };

    return {
      reviewDoc,
      findingsStore,
      dlqItems,
      releasedCalls,
      auditCalls,
      setRepoExists: (val) => {
        repoExists = val;
      },
      deps: {
        reviewModel,
        repositoryModel,
        userModel: { findById: () => ({ select: async () => null }) },
        findingModel: {
          deleteMany: async () => {
            findingsStore.length = 0;
          },
          insertMany: async (rows) => {
            findingsStore.push(...rows);
          },
        },
        agentRunModel: { deleteMany: async () => {}, insertMany: async () => {} },
        agentMessageModel: { deleteMany: async () => {}, insertMany: async () => {} },
        fetchSnapshot: async () => reviewDoc.filesSnapshot,
        emitUpdateFn: jest.fn(),
        auditFn: async (entry) => auditCalls.push(entry),
        releaseQuotaFn: async (resObj) => releasedCalls.push(resObj),
        dlqEnqueueFn: async (item) => dlqItems.push(item),
        pollIntervalMs: 1,
        maxPollAttempts: 5,
      },
    };
  }

  test('BullMQ retry succeeds after transient failure without duplicating findings or double-charging', async () => {
    const h = buildWorkerHarness();
    let execCount = 0;
    const processor = createReviewProcessor({
      ...h.deps,
      executeReviewFn: async () => {
        execCount += 1;
        if (execCount === 1) {
          const err = new Error('AI engine 503 unavailable');
          err.statusCode = 503;
          throw err;
        }
      },
      getStatusFn: async () => ({
        status: 'completed',
        progress: 100,
        current_stage: 'completed',
        agent_runs: [{ agent_name: 'reviewer', status: 'completed', findings_count: 1 }],
        agent_messages: [],
        report: {
          stats: { files_analyzed: 1, total_lines: 1, total_findings: 1, critical: 1 },
          findings: [
            {
              title: 'Sample bug',
              description: 'Desc',
              category: 'bug',
              severity: 'high',
              file_path: 'src/app.js',
              start_line: 1,
              end_line: 1,
              agent_name: 'bug_detection',
            },
          ],
        },
      }),
    });

    // Attempt 1 fails transiently -> status reset to QUEUED, retryCount=1, rethrows for BullMQ backoff, NO quota refund
    await expect(processor(reviewIdA, { attempt: 1, maxAttempts: 3 })).rejects.toThrow('503');
    expect(h.reviewDoc.status).toBe(REVIEW_STATUS.QUEUED);
    expect(h.reviewDoc.retryCount).toBe(1);
    expect(h.releasedCalls).toHaveLength(0);
    expect(h.dlqItems).toHaveLength(0);

    // Attempt 2 succeeds -> COMPLETED atomically with persisted resultRef & 1 finding
    const okRes = await processor(reviewIdA, { attempt: 2, maxAttempts: 3 });
    expect(okRes.completed).toBe(true);
    expect(h.reviewDoc.status).toBe(REVIEW_STATUS.COMPLETED);
    expect(h.reviewDoc.resultRef).toBe(`review-report:${String(reviewIdA)}`);
    expect(h.findingsStore).toHaveLength(1);
    expect(h.auditCalls).toHaveLength(1);

    // Duplicate delivery after completion -> idempotent no-op, no extra audit/findings
    const dupRes = await processor(reviewIdA, { attempt: 3, maxAttempts: 3 });
    expect(dupRes.skipped).toBe(true);
    expect(h.findingsStore).toHaveLength(1);
    expect(h.auditCalls).toHaveLength(1);
  });

  test('Exhausted retries move review to DLQ & refund quota once; permanent errors throw UnrecoverableError immediately', async () => {
    const h = buildWorkerHarness();
    const processor = createReviewProcessor({
      ...h.deps,
      executeReviewFn: async () => {
        const err = new Error('Connection reset');
        err.statusCode = 502;
        throw err;
      },
    });

    await expect(processor(reviewIdA, { attempt: 3, maxAttempts: 3 })).rejects.toThrow('Connection reset');
    expect(h.reviewDoc.status).toBe(REVIEW_STATUS.FAILED);
    expect(h.reviewDoc.failureDetails.attemptsMade).toBe(3);
    expect(h.dlqItems).toHaveLength(1);
    expect(h.releasedCalls).toHaveLength(1);

    // Permanent missing repo -> UnrecoverableError immediately, no retry loop
    const hPerm = buildWorkerHarness();
    hPerm.setRepoExists(false);
    const permProc = createReviewProcessor(hPerm.deps);
    await expect(permProc(reviewIdA, { attempt: 1, maxAttempts: 3 })).rejects.toBeInstanceOf(UnrecoverableError);
    expect(hPerm.reviewDoc.status).toBe(REVIEW_STATUS.FAILED);
    expect(hPerm.reviewDoc.failureDetails.permanent).toBe(true);
    expect(hPerm.releasedCalls).toHaveLength(1);
    expect(hPerm.dlqItems).toHaveLength(1);
  });

  test('AI engine restart mid-poll (404) re-dispatches from Mongo snapshot & stale RUNNING job reconciles cleanly', async () => {
    const h = buildWorkerHarness();
    let execCalls = 0;
    let pollCalls = 0;
    const processor = createReviewProcessor({
      ...h.deps,
      executeReviewFn: async () => {
        execCalls += 1;
      },
      getStatusFn: async () => {
        pollCalls += 1;
        if (pollCalls === 1) {
          const err = new Error('Review not found after AI restart');
          err.statusCode = 404;
          throw err;
        }
        return {
          status: 'completed',
          progress: 100,
          current_stage: 'completed',
          agent_runs: [],
          agent_messages: [],
          report: { stats: { files_analyzed: 1, total_lines: 1, total_findings: 0 }, findings: [] },
        };
      },
    });

    const res = await processor(reviewIdA, { attempt: 1, maxAttempts: 3 });
    expect(res.completed).toBe(true);
    expect(execCalls).toBe(2);
    expect(h.reviewDoc.status).toBe(REVIEW_STATUS.COMPLETED);

    // Stale job reconciliation recovers stuck RUNNING review back to QUEUED, then marks FAILED + refunds if retries exhausted
    const staleDoc = {
      _id: reviewIdA,
      status: REVIEW_STATUS.RUNNING,
      retryCount: 0,
      lastHeartbeatAt: new Date(Date.now() - 10 * 60 * 1000),
      updatedAt: new Date(Date.now() - 10 * 60 * 1000),
      quotaReservation: { reserved: true, released: false, amount: 1 },
    };
    const fakeReviewModel = {
      find: () => ({
        select: () => ({
          sort: () => ({
            limit: async () => [staleDoc],
          }),
        }),
      }),
      async findOneAndUpdate(_q, upd) {
        if (upd?.$set) Object.assign(staleDoc, upd.$set);
        return { ...staleDoc };
      },
    };
    const enqueued = [];
    const rec1 = await reconcileStaleReviews({
      reviewModel: fakeReviewModel,
      enqueueFn: async (id) => {
        enqueued.push(String(id));
        return true;
      },
      staleAfterMs: 60000,
    });
    expect(rec1.recovered).toBe(1);
    expect(staleDoc.status).toBe(REVIEW_STATUS.QUEUED);
    expect(staleDoc.retryCount).toBe(1);
    expect(enqueued).toEqual([String(reviewIdA)]);
  });
});
