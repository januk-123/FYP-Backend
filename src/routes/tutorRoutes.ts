import { Router } from 'express';
import {
  createAvailability,
  deleteAvailability,
  listAvailabilityForTutor,
  listTutors
} from '../controllers/tutorController';
import { authorizeRoles, protect } from '../middleware/auth';

const router = Router();

router.get('/', listTutors);
router.get('/:tutorId/availability', listAvailabilityForTutor);
router.post('/me/availability', protect, authorizeRoles('tutor', 'admin'), createAvailability);
router.delete('/me/availability/:slotId', protect, authorizeRoles('tutor', 'admin'), deleteAvailability);

export default router;
