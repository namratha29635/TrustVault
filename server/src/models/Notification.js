import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: [
        'WELCOME',
        'DOCUMENT_SHARED',
        'ACCESS_REVOKED',
        'ACCESS_REQUEST',
        'REQUEST_DECIDED',
        'ROLE_CHANGED',
        'PROJECT_ASSIGNED',
        'PROJECT_STATUS_UPDATED',
        'DOCUMENT_PROGRESS',
        'PERSONAL_MESSAGE',
        'DOCUMENT_COMMENT',
      ],
      required: true,
    },
    title: {
      type: String,
      required: true,
      maxlength: 140,
    },
    message: {
      type: String,
      required: true,
      maxlength: 500,
    },
    documentUuid: {
      type: String,
      default: null,
    },
    projectUuid: {
      type: String,
      default: null,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    senderEmail: {
      type: String,
      default: null,
    },
    senderName: {
      type: String,
      default: null,
    },
    read: {
      type: Boolean,
      default: false,
      index: true,
    },
    emailStatus: {
      type: String,
      enum: ['skipped', 'sent', 'failed'],
      default: 'skipped',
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

export const Notification = mongoose.model('Notification', notificationSchema);
