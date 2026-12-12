import bcrypt from 'bcryptjs';
import { getEnv } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { User } from '../models/User.js';
import { Document } from '../models/Document.js';
import { DocumentShare } from '../models/DocumentShare.js';
import { AuditLog } from '../models/AuditLog.js';
import { AccessRequest } from '../models/AccessRequest.js';
import { Notification } from '../models/Notification.js';
import { Project } from '../models/Project.js';
import { SecurityEvent } from '../models/SecurityEvent.js';
import { AdminInvite } from '../models/AdminInvite.js';
import { ProjectRequest } from '../models/ProjectRequest.js';
import { SystemConfig } from '../models/SystemConfig.js';

async function migrate() {
  const env = getEnv();
  await connectDatabase(env.mongodbUri);

  console.log('Syncing Mongoose indexes...');
  await Promise.all([
    User.syncIndexes(),
    Document.syncIndexes(),
    DocumentShare.syncIndexes(),
    AuditLog.syncIndexes(),
    AccessRequest.syncIndexes(),
    Notification.syncIndexes(),
    Project.syncIndexes(),
    SecurityEvent.syncIndexes(),
    AdminInvite.syncIndexes(),
    ProjectRequest.syncIndexes(),
    SystemConfig.syncIndexes(),
  ]);
  console.log('Indexes synced successfully.');

  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const adminName = process.env.ADMIN_NAME?.trim();
  const adminPassword = process.env.ADMIN_PASSWORD;

  if (adminEmail && adminName && adminPassword) {
    const existing = await User.findOne({ email: adminEmail });
    if (!existing) {
      const passwordHash = await bcrypt.hash(adminPassword, 12);
      await User.create({
        name: adminName,
        email: adminEmail,
        passwordHash,
        role: 'admin',
        status: 'active',
      });
      console.log(`Seeded admin account: ${adminEmail}`);
    } else {
      if (!existing.status) {
        existing.status = 'active';
        await existing.save();
      }
      console.log(`Admin account already exists: ${adminEmail}`);
    }
  } else {
    console.log('ADMIN_* env vars not set; skipping admin seed.');
  }

  const backfilled = await User.updateMany(
    { $or: [{ status: { $exists: false } }, { status: null }] },
    { $set: { status: 'active' } }
  );
  if (backfilled.modifiedCount > 0) {
    console.log(`Backfilled status=active on ${backfilled.modifiedCount} legacy user(s).`);
  }

  await disconnectDatabase();
  console.log('Migration complete.');
}

migrate().catch(async (err) => {
  console.error('Migration failed:', err);
  await disconnectDatabase();
  process.exit(1);
});
