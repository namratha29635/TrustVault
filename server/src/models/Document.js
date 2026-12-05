import crypto from 'node:crypto';
import mongoose from 'mongoose';

const documentSchema = new mongoose.Schema(
  {
    uuid: {
      type: String,
      required: true,
      unique: true,
      default: () => crypto.randomUUID(),
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    originalName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    mimeType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 0,
    },
    gridFsFileId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      default: null,
      index: true,
    },
    folder: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '/',
    },
    currentVersion: {
      type: Number,
      default: 1,
      min: 1,
    },
    versions: {
      type: [
        {
          versionNumber: { type: Number, required: true },
          gridFsFileId: { type: mongoose.Schema.Types.ObjectId, required: true },
          originalName: { type: String, required: true },
          mimeType: { type: String, required: true },
          sizeBytes: { type: Number, required: true },
          uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
          uploadedByEmail: { type: String, required: true },
          note: { type: String, maxlength: 240, default: '' },
          createdAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    comments: {
      type: [
        {
          authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
          authorName: { type: String, required: true },
          authorEmail: { type: String, required: true },
          text: { type: String, required: true, maxlength: 500 },
          createdAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    permissionOverrides: {
      type: [
        {
          userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
          view: { type: Boolean, default: false },
          upload: { type: Boolean, default: false },
          edit: { type: Boolean, default: false },
          download: { type: Boolean, default: false },
          share: { type: Boolean, default: false },
          delete: { type: Boolean, default: false },
        },
      ],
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

export const Document = mongoose.model('Document', documentSchema);
