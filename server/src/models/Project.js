import crypto from 'node:crypto';
import mongoose from 'mongoose';

const projectMemberSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    projectRole: {
      type: String,
      enum: ['manager', 'editor', 'viewer'],
      required: true,
    },
    workStatus: {
      type: String,
      enum: ['not_started', 'in_progress', 'submitted'],
      default: 'not_started',
    },
    deadline: {
      type: Date,
      default: null,
    },
    assignmentNote: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    statusNote: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    statusUpdatedAt: {
      type: Date,
      default: Date.now,
    },
    submittedAt: {
      type: Date,
      default: null,
    },
    addedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const projectSchema = new mongoose.Schema(
  {
    uuid: {
      type: String,
      required: true,
      unique: true,
      default: () => crypto.randomUUID(),
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    status: {
      type: String,
      enum: ['active', 'archived'],
      default: 'active',
      index: true,
    },
    deadline: {
      type: Date,
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    members: {
      type: [projectMemberSchema],
      default: [],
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

projectSchema.index({ 'members.userId': 1 });

export const Project = mongoose.model('Project', projectSchema);
