import mongoose from 'mongoose';
import { assertMaintenanceDatabase, connectMaintenanceDatabase, localMaintenanceTarget } from '../config/maintenanceTarget.js';
import { Category } from '../models/Category.js';
import { Location } from '../models/Location.js';

const categories = [
  'Electrical', 'Furniture', 'Air Conditioning and Fans', 'Computer and Network',
  'Classroom Equipment', 'Plumbing', 'Washroom Maintenance', 'Other',
];

// These labels are fictional. Edit the entries before first use if needed.
const locations = [
  { locationCode: 'DEMO-A-101', building: 'Demo Academic Block', floor: '1', room: '101' },
  { locationCode: 'DEMO-LAB-G1', building: 'Demo Technology Centre', floor: 'Ground', room: 'Computer Lab G1' },
  { locationCode: 'DEMO-LIB-READ', building: 'Demo Library', floor: 'Ground', room: 'Reading Room' },
];

try {
  process.loadEnvFile();
  if (process.env.NODE_ENV === 'production') throw new Error('Development only');
  const target = localMaintenanceTarget(process.env.MONGO_URI);
  await connectMaintenanceDatabase(target);
  assertMaintenanceDatabase(mongoose.connection, target);
  await Promise.all([Category.createIndexes(), Location.createIndexes()]);
  const now = new Date();
  for (const name of categories) {
    const normalizedName = name.toLowerCase();
    await Category.updateOne({ normalizedName }, {
      $setOnInsert: { name, normalizedName, isActive: true, createdAt: now, updatedAt: now },
    }, { upsert: true, timestamps: false });
  }
  for (const location of locations) {
    const normalizedKey = JSON.stringify([location.building, location.floor, location.room].map((value) => value.trim().toLowerCase()));
    const displayName = `${location.building} — ${location.room}`;
    await Location.updateOne({ locationCode: location.locationCode }, {
      $setOnInsert: { ...location, displayName, normalizedKey, isActive: true, createdAt: now, updatedAt: now },
    }, { upsert: true, timestamps: false });
  }
  console.log('Demonstration categories and fictional locations are available.');
} catch (error) {
  console.error('Catalog setup failed.', error.code || error.name);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
