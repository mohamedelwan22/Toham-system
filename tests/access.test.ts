import { describe, expect, it } from 'vitest';
import { canAccessRep } from '../backend/src/lib/access';

describe('canAccessRep', () => {
  it('returns true when admin', () => {
    expect(canAccessRep({ role: 'admin', repId: undefined }, undefined)).toBe(true);
  });

  it('returns true when same rep', () => {
    expect(canAccessRep({ role: 'rep', repId: 'rep-123' }, 'rep-123')).toBe(true);
  });

  it('returns false when different rep', () => {
    expect(canAccessRep({ role: 'rep', repId: 'rep-123' }, 'rep-456')).toBe(false);
  });

  it('returns false when ownerRepId is null', () => {
    expect(canAccessRep({ role: 'rep', repId: 'rep-123' }, null)).toBe(false);
  });

  it('returns false when ownerRepId is undefined', () => {
    expect(canAccessRep({ role: 'rep', repId: 'rep-123' }, undefined)).toBe(false);
  });
});