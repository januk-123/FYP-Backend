import { Schema, model, Document, Types } from 'mongoose';

export type BookingStatus = 'pending' | 'confirmed' | 'cancelled' | 'completed';

export interface IBooking extends Document {
  student: Types.ObjectId;
  tutor: Types.ObjectId;
  availability: Types.ObjectId;
  subject: string;
  notes?: string;
  sessionStart: Date;
  sessionEnd: Date;
  price: number;
  status: BookingStatus;
  createdAt: Date;
  updatedAt: Date;
}

const BookingSchema = new Schema<IBooking>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    tutor: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    availability: {
      type: Schema.Types.ObjectId,
      ref: 'TutorAvailability',
      required: true,
      unique: true
    },
    subject: {
      type: String,
      required: true,
      trim: true
    },
    notes: {
      type: String,
      trim: true
    },
    sessionStart: {
      type: Date,
      required: true
    },
    sessionEnd: {
      type: Date,
      required: true
    },
    price: {
      type: Number,
      required: true,
      min: 0
    },
    status: {
      type: String,
      enum: ['pending', 'confirmed', 'cancelled', 'completed'],
      default: 'confirmed',
      index: true
    }
  },
  { timestamps: true }
);

export default model<IBooking>('Booking', BookingSchema);
