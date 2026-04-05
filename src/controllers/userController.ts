import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import User from '../models/User';

const sanitizeUser = (user: any) => {
  const plain = user && typeof user.toObject === 'function' ? user.toObject() : user;
  if (plain) delete plain.password;
  return plain;
};

export const listUsers = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const users = await User.find().lean();
    res.json(users);
  } catch (err) {
    next(err);
  }
};

export const getUserById = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const user = await User.findById(req.params.id).lean();

    if (!user) {
      res.status(404);
      return next(new Error('User not found'));
    }

    res.json(user);
  } catch (err) {
    next(err);
  }
};

export const createUser = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { name, email, password, role, bio, subjects, hourlyRate, experienceYears, education } = req.body;

    if (!password) {
      res.status(400);
      return next(new Error('password is required'));
    }

    const existing = await User.findOne({ email }).lean();
    if (existing) {
      res.status(409);
      return next(new Error('Email already exists'));
    }

    const hashed = await bcrypt.hash(password, 10);
    const user = await User.create({
      name,
      email,
      password: hashed,
      role,
      bio,
      subjects,
      hourlyRate,
      experienceYears,
      education
    });
    res.status(201).json(sanitizeUser(user));
  } catch (err) {
    next(err);
  }
};

export const updateUser = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { name, email, role, bio, subjects, password, hourlyRate, experienceYears, education } = req.body;

    const updateData: any = {
      name,
      email,
      role,
      bio,
      subjects,
      hourlyRate,
      experienceYears,
      education
    };
    if (password) {
      updateData.password = await bcrypt.hash(password, 10);
    }

    const updated = await User.findByIdAndUpdate(req.params.id, updateData, {
      new: true,
      runValidators: true,
      context: 'query'
    });

    if (!updated) {
      res.status(404);
      return next(new Error('User not found'));
    }

    res.json(sanitizeUser(updated));
  } catch (err) {
    next(err);
  }
};

export const deleteUser = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const deleted = await User.findByIdAndDelete(req.params.id).lean();

    if (!deleted) {
      res.status(404);
      return next(new Error('User not found'));
    }

    res.status(204).send();
  } catch (err) {
    next(err);
  }
};
