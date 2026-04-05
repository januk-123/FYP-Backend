import { Response, NextFunction } from 'express';
import Booking from '../models/Booking';
import TutorAvailability from '../models/TutorAvailability';
import User from '../models/User';
import { AuthenticatedRequest } from '../middleware/auth';

export const createBooking = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const studentId = req.user?.id;
    const { availabilityId, subject, notes } = req.body;

    if (!studentId) {
      res.status(401);
      return next(new Error('Unauthorized'));
    }

    if (!availabilityId || !subject) {
      res.status(400);
      return next(new Error('availabilityId and subject are required'));
    }

    const slot = await TutorAvailability.findOneAndUpdate(
      { _id: availabilityId, isBooked: false },
      { $set: { isBooked: true } },
      { new: true }
    );

    if (!slot) {
      res.status(409);
      return next(new Error('Slot is not available'));
    }

    if (slot.tutor.toString() === studentId) {
      await TutorAvailability.findByIdAndUpdate(slot._id, { isBooked: false });
      res.status(400);
      return next(new Error('You cannot book your own slot'));
    }

    const tutor = await User.findById(slot.tutor).lean();
    const price = tutor?.hourlyRate ?? 0;

    const booking = await Booking.create({
      student: studentId,
      tutor: slot.tutor,
      availability: slot._id,
      subject,
      notes,
      sessionStart: slot.startTime,
      sessionEnd: slot.endTime,
      price,
      status: 'confirmed'
    });

    res.status(201).json(booking);
  } catch (err: any) {
    if (err?.code === 11000) {
      res.status(409);
      return next(new Error('Booking already exists for this slot'));
    }
    next(err);
  }
};

export const listMyBookings = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = req.user?.id;
    const role = req.user?.role;

    if (!userId || !role) {
      res.status(401);
      return next(new Error('Unauthorized'));
    }

    const query =
      role === 'tutor' ? { tutor: userId } : role === 'student' ? { student: userId } : {};

    const bookings = await Booking.find(query)
      .populate('student', 'name email')
      .populate('tutor', 'name email subjects hourlyRate')
      .sort({ createdAt: -1 })
      .lean();

    res.json(bookings);
  } catch (err) {
    next(err);
  }
};

export const updateBookingStatus = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = req.user?.id;
    const role = req.user?.role;
    const { status } = req.body;

    if (!userId || !role) {
      res.status(401);
      return next(new Error('Unauthorized'));
    }

    if (!['confirmed', 'cancelled', 'completed'].includes(status)) {
      res.status(400);
      return next(new Error('status must be one of confirmed, cancelled, completed'));
    }

    const booking = await Booking.findById(req.params.id);
    if (!booking) {
      res.status(404);
      return next(new Error('Booking not found'));
    }

    const canUpdate =
      role === 'admin' ||
      booking.tutor.toString() === userId ||
      booking.student.toString() === userId;

    if (!canUpdate) {
      res.status(403);
      return next(new Error('Forbidden'));
    }

    booking.status = status;
    await booking.save();

    if (status === 'cancelled') {
      await TutorAvailability.findByIdAndUpdate(booking.availability, { isBooked: false });
    }

    res.json(booking);
  } catch (err) {
    next(err);
  }
};
