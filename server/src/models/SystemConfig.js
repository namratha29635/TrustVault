import mongoose from 'mongoose';

const systemConfigSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'global',
    },
    allowSelfRegistration: {
      type: Boolean,
      default: true,
    },
    requireAccessRequestReason: {
      type: Boolean,
      default: false,
    },
    defaultShareExpiryHours: {
      type: Number,
      default: null,
      min: 1,
      max: 8760,
    },
    maxUploadSizeMb: {
      type: Number,
      default: 10,
      min: 1,
      max: 100,
    },
    updatedByEmail: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

export const SystemConfig = mongoose.model('SystemConfig', systemConfigSchema);

export async function getSystemConfig() {
  let doc = await SystemConfig.findOne({ key: 'global' }).lean();
  if (!doc) {
    doc = (await SystemConfig.create({ key: 'global' })).toObject();
  }
  return doc;
}
