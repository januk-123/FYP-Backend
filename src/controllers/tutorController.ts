import { Response, NextFunction } from 'express';
import { FilterQuery } from 'mongoose';
import User, { IUser } from '../models/User';
import TutorAvailability from '../models/TutorAvailability';
import { AuthenticatedRequest } from '../middleware/auth';

export const listTutors = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { subject, search, minRate, maxRate } = req.query;

    const query: FilterQuery<IUser> = { role: 'tutor' };

    if (subject) {
      query.subjects = { $in: [String(subject).toLowerCase()] };
    }

    if (search) {
      query.$or = [
        { name: { $regex: String(search), $options: 'i' } },
        { bio: { $regex: String(search), $options: 'i' } },
        { education: { $regex: String(search), $options: 'i' } }
      ];
    }

    const hourlyRateFilter: { $gte?: number; $lte?: number } = {};
    if (minRate !== undefined) hourlyRateFilter.$gte = Number(minRate);
    if (maxRate !== undefined) hourlyRateFilter.$lte = Number(maxRate);
    if (Object.keys(hourlyRateFilter).length > 0) {
      query.hourlyRate = hourlyRateFilter;
    }

    const tutors = await User.find(query)
      .select('-password')
      .sort({ createdAt: -1 })
      .lean();

    res.json(tutors);
  } catch (err) {
    next(err);
  }
};

export const createAvailability = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const tutorId = req.user?.id;
    const { startTime, endTime } = req.body;

    if (!tutorId) {
      res.status(401);
      return next(new Error('Unauthorized'));
    }

    if (!startTime || !endTime) {
      res.status(400);
      return next(new Error('startTime and endTime are required'));
    }

    const start = new Date(startTime);
    const end = new Date(endTime);

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end) {
      res.status(400);
      return next(new Error('Invalid availability time range'));
    }

    const slot = await TutorAvailability.create({
      tutor: tutorId,
      startTime: start,
      endTime: end
    });

    res.status(201).json(slot);
  } catch (err: any) {
    if (err?.code === 11000) {
      res.status(409);
      return next(new Error('This availability slot already exists'));
    }
    next(err);
  }
};

export const listAvailabilityForTutor = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { tutorId } = req.params;
    const { from, to } = req.query;

    const filter: any = { tutor: tutorId, isBooked: false };

    if (from || to) {
      filter.startTime = {};
      if (from) filter.startTime.$gte = new Date(String(from));
      if (to) filter.startTime.$lte = new Date(String(to));
    }

    const slots = await TutorAvailability.find(filter).sort({ startTime: 1 }).lean();
    res.json(slots);
  } catch (err) {
    next(err);
  }
};

export const deleteAvailability = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const tutorId = req.user?.id;

    if (!tutorId) {
      res.status(401);
      return next(new Error('Unauthorized'));
    }

    const deleted = await TutorAvailability.findOneAndDelete({
      _id: req.params.slotId,
      tutor: tutorId,
      isBooked: false
    }).lean();

    if (!deleted) {
      res.status(404);
      return next(new Error('Availability slot not found or already booked'));
    }

    res.status(204).send();
  } catch (err) {
    next(err);
  }
};
