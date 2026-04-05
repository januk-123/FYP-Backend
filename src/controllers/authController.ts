import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from '../models/User';

const sanitizeUser = (user: any) => {
  const plain = user && typeof user.toObject === 'function' ? user.toObject() : user;
  if (plain) delete plain.password;
  return plain;
};

export const register = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { name, email, password, role, bio, subjects, hourlyRate, experienceYears, education } = req.body;

    if (!name || !email || !password) {
      res.status(400);
      return next(new Error('name, email, and password are required'));
    }

    const existing = await User.findOne({ email }).lean();
    if (existing) {
      res.status(409);
      return next(new Error('Email already registered'));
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

    const token = jwt.sign(
      { sub: user._id.toString(), role: user.role },
      process.env.JWT_SECRET || 'changeme',
      { expiresIn: '7d' }
    );

    res.status(201).json({ user: sanitizeUser(user), token });
  } catch (err) {
    next(err);
  }
};

export const login = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      res.status(400);
      return next(new Error('email and password are required'));
    }

    const user = await User.findOne({ email }).select('+password');
    if (!user) {
      res.status(401);
      return next(new Error('Invalid credentials'));
    }

    const passwordMatch = await bcrypt.compare(password, user.password);
    if (!passwordMatch) {
      res.status(401);
      return next(new Error('Invalid credentials'));
    }

    const token = jwt.sign(
      { sub: user._id.toString(), role: user.role },
      process.env.JWT_SECRET || 'changeme',
      { expiresIn: '7d' }
    );

    res.json({ user: sanitizeUser(user), token });
  } catch (err) {
    next(err);
  }
};
