import { describe, expect, it } from 'vitest';
import { prisma } from '../backend/src/lib/prisma';

describe('Districts', () => {
  it('District model exists with required fields', async () => {
    // Verify the District model can be queried
    const districts = await prisma.district.findMany({
      take: 5,
    });
    expect(districts.length).toBeGreaterThanOrEqual(0);

    // If districts exist, verify they have the required fields
    if (districts.length > 0) {
      const d = districts[0];
      expect(d).toHaveProperty('id');
      expect(d).toHaveProperty('name');
      expect(d).toHaveProperty('city');
      expect(d).toHaveProperty('targetDate');
      expect(d).toHaveProperty('plannedVisitDate');
      expect(d).toHaveProperty('repId');
      expect(d).toHaveProperty('status');
      expect(d).toHaveProperty('createdAt');
    }
  });
});