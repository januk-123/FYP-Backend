import { Schema, model, Document } from 'mongoose';

export type UserRole = 'student' | 'tutor' | 'admin';

export interface IUser extends Document {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  bio?: string;
  subjects: string[];
  hourlyRate?: number;
  experienceYears?: number;
  education?: string;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true
    },
    password: {
      type: String,
      required: true,
      minlength: 6,
      select: false
    },
    role: {
      type: String,
      enum: ['student', 'tutor', 'admin'],
      default: 'student'
    },
    bio: { type: String, trim: true },
    subjects: { type: [String], default: [] },
    hourlyRate: {
      type: Number,
      min: 0
    },
    experienceYears: {
      type: Number,
      min: 0,
      default: 0
    },
    education: { type: String, trim: true }
  },
  { timestamps: true }
);

export default model<IUser>('User', UserSchema);
