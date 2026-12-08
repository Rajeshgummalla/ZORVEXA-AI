import { USER_ROLES } from '@devcrew/shared-types';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { User } from '../modules/users/user.model.js';
import { hashPassword } from '../utils/password.js';

async function run() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const name = (process.env.ADMIN_NAME || 'DevCrew Admin').trim();

  if (!email || !password) {
    console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD environment variables before running.');
    process.exit(1);
  }

  const connected = await connectDatabase();
  if (!connected) {
    console.error('Unable to connect to MongoDB.');
    process.exit(1);
  }

  try {
    const existing = await User.findOne({ email });
    if (existing) {
      existing.role = USER_ROLES.ADMIN;
      existing.isActive = true;
      await existing.save();
      console.log(`Promoted existing user ${email} to admin.`);
    } else {
      const passwordHash = await hashPassword(password);
      await User.create({
        name,
        email,
        passwordHash,
        role: USER_ROLES.ADMIN,
        isActive: true,
      });
      console.log(`Created admin user ${email}.`);
    }
  } finally {
    await disconnectDatabase();
  }
}

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
