import mongoose from 'mongoose';

export const AUDIT_ACTIONS = Object.freeze([
  'REGISTER',
  'LOGIN',
  'LOGOUT',
  'UPLOAD',
  'UPDATE_DOCUMENT',
  'SHARE',
  'REVOKE',
  'VIEW',
  'DOWNLOAD',
  'DELETE',
  'ACCESS_REQUEST',
  'ACCESS_APPROVED',
  'ACCESS_DENIED_REQUEST',
  'ROLE_CHANGE',
  'ACCESS_DENIED',
]);

const auditLogSchema = new mongoose.Schema(
  {
    sequence: {
      type: Number,
      required: true,
      unique: true,
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    actorEmail: {
      type: String,
      required: true,
    },
    action: {
      type: String,
      enum: AUDIT_ACTIONS,
      required: true,
      index: true,
    },
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      default: null,
      index: true,
    },
    documentUuid: {
      type: String,
      default: null,
      index: true,
    },
    documentName: {
      type: String,
      default: null,
    },
    documentOwnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    targetUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    targetEmail: {
      type: String,
      default: null,
    },
    permission: {
      type: String,
      enum: ['view', 'download', null],
      default: null,
    },
    details: {
      type: String,
      default: null,
    },
    ipAddress: {
      type: String,
      default: null,
    },
    timestamp: {
      type: Date,
      required: true,
      index: true,
    },
    prevHash: {
      type: String,
      required: true,
    },
    entryHash: {
      type: String,
      required: true,
      unique: true,
    },
  },
  {
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        return ret;
      },
    },
  }
);

// Enforce append-only semantics at the ODM layer as defense-in-depth.
const IMMUTABLE_ERROR = new Error('AuditLog entries are append-only and cannot be modified or deleted.');
const blockedOperations = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'findByIdAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
  'findByIdAndDelete',
];

for (const op of blockedOperations) {
  auditLogSchema.pre(op, function blockAuditMutation() {
    throw IMMUTABLE_ERROR;
  });
}

auditLogSchema.pre('save', function blockModifyExisting(next) {
  if (!this.isNew) {
    return next(IMMUTABLE_ERROR);
  }
  return next();
});

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
