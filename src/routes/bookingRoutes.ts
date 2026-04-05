import { Router } from 'express';
import { createBooking, listMyBookings, updateBookingStatus } from '../controllers/bookingController';
import { protect } from '../middleware/auth';

const router = Router();

router.post('/', protect, createBooking);
router.get('/my', protect, listMyBookings);
router.patch('/:id/status', protect, updateBookingStatus);

export default router;
