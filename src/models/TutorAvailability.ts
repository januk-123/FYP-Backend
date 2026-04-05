import { Schema, model, Document, Types } from 'mongoose';

export interface ITutorAvailability extends Document {
  tutor: Types.ObjectId;
  startTime: Date;
  endTime: Date;
  isBooked: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const TutorAvailabilitySchema = new Schema<ITutorAvailability>(
  {
    tutor: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    startTime: {
      type: Date,
      required: true,
      index: true
    },
    endTime: {
      type: Date,
      required: true,
      index: true
    },
    isBooked: {
      type: Boolean,
      default: false,
      index: true
    }
  },
  { timestamps: true }
);

TutorAvailabilitySchema.index(
  { tutor: 1, startTime: 1, endTime: 1 },
  { unique: true, name: 'unique_tutor_slot' }
);

export default model<ITutorAvailability>('TutorAvailability', TutorAvailabilitySchema);
