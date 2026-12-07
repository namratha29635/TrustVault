import crypto from 'node:crypto';
import mongoose from 'mongoose';

const documentShareSchema = new mongoose.Schema(
  {
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
      index: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    sharedWithUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    permission: {
      type: String,
      enum: ['view', 'download', 'edit'],
      required: true,
    },
    shareToken: {
      type: String,
      required: true,
      unique: true,
      default: () => crypto.randomBytes(32).toString('hex'),
    },
    revokedAt: {
      type: Date,
      default: null,
      index: true,
    },
    revokedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    expiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    message: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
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

// Only one active (unrevoked) share per (document, recipient) at a time.
// Revoked shares stay in history with their old shareToken permanently invalidated.
documentShareSchema.index(
  { documentId: 1, sharedWithUserId: 1 },
  {
    unique: true,
    partialFilterExpression: { revokedAt: null },
  }
);

export const DocumentShare = mongoose.model('DocumentShare', documentShareSchema);
