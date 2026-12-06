import mongoose from 'mongoose';

const projectRequestSchema = new mongoose.Schema(
  {
    requesterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    requesterEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    requesterName: {
      type: String,
      required: true,
      trim: true,
    },
    requesterRole: {
      type: String,
      required: true,
    },
    requestedProjectName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    requestedRole: {
      type: String,
      enum: ['editor', 'viewer', 'manager'],
      default: 'editor',
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    status: {
      type: String,
      enum: ['pending', 'approved', 'denied'],
      default: 'pending',
      index: true,
    },
    assignedProjectUuid: {
      type: String,
      default: null,
    },
    assignedProjectName: {
      type: String,
      default: null,
    },
    decisionNote: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    decidedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    decidedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

export const ProjectRequest = mongoose.model('ProjectRequest', projectRequestSchema);
