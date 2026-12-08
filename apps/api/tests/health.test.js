import request from 'supertest';
import { createApp } from '../src/app.js';

describe('API Health Endpoints', () => {
  const app = createApp();

  test('GET /api/v1/health returns liveness payload', async () => {
    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toMatchObject({
      service: 'devcrew-api',
      status: 'healthy',
    });
    expect(typeof response.body.data.uptimeSeconds).toBe('number');
  });

  test('GET /api/v1/health/services returns structured dependency statuses', async () => {
    const response = await request(app).get('/api/v1/health/services');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toHaveProperty('dependencies.mongodb.status');
    expect(response.body.data).toHaveProperty('dependencies.redis.status');
    expect(response.body.data).toHaveProperty('dependencies.aiEngine.status');
  });

  test('GET /api/v1/unknown returns 404 standardized error envelope', async () => {
    const response = await request(app).get('/api/v1/unknown');

    expect(response.status).toBe(404);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});
