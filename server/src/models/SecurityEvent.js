import mongoose from 'mongoose';

export const SECURITY_EVENT_TYPES = Object.freeze([
  'FAILED_LOGIN',
  'MULTIPLE_FAILED_LOGINS',
  'UNAUTHORIZED_DOCUMENT_ACCESS',
  'SUSPENDED_ACCOUNT_ACCESS',
  'PERMISSION_VIOLATION',
  'ROLE_ESCALATION_ATTEMPT',
  'SUSPICIOUS_ACTIVITY',
]);

const securityEventSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: SECURITY_EVENT_TYPES,
      required: true,
      index: true,
    },
    severity: {
      type: String,
      enum: ['Low', 'Medium', 'High'],
      required: true,
      index: true,
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    actorEmail: {
      type: String,
      default: null,
      index: true,
    },
    documentUuid: {
      type: String,
      default: null,
    },
    projectUuid: {
      type: String,
      default: null,
    },
    ipAddress: {
      type: String,
      default: null,
    },
    details: {
      type: String,
      required: true,
      maxlength: 500,
    },
    reviewed: {
      type: Boolean,
      default: false,
      index: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedByEmail: {
      type: String,
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    resolutionNote: {
      type: String,
      maxlength: 400,
      default: null,
    },
    timestamp: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    timestamps: false,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

export const SecurityEvent = mongoose.model('SecurityEvent', securityEventSchema);
