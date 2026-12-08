import { Router } from 'express';
import { getHealth, getReadiness, getServicesOverview } from './health.controller.js';

const router = Router();

router.get('/', getHealth);
router.get('/ready', getReadiness);
router.get('/services', getServicesOverview);

export default router;
