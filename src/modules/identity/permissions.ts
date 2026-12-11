export const ROLES = [
  'school_admin',
  'principal',
  'teacher',
  'homeroom_teacher',
  'student',
  'guardian',
] as const;
export type Role = (typeof ROLES)[number];

export type Permission =
  | 'school:manage'
  | 'class:read'
  | 'student:read'
  | 'attendance:write'
  | 'grade:write'
  | 'report:note'
  | 'report:publish'
  | 'announcement:write'
  | 'site:manage';

/** Daftar izin per peran. Peran siswa dan wali hanya membaca data miliknya (dicek terpisah). */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  school_admin: [
    'school:manage',
    'class:read',
    'student:read',
    'attendance:write',
    'grade:write',
    'report:note',
    'report:publish',
    'announcement:write',
    'site:manage',
  ],
  principal: ['class:read', 'student:read', 'report:publish', 'announcement:write', 'site:manage'],
  teacher: ['class:read', 'student:read', 'attendance:write', 'grade:write'],
  homeroom_teacher: [
    'class:read',
    'student:read',
    'attendance:write',
    'grade:write',
    'report:note',
    'report:publish',
  ],
  student: [],
  guardian: [],
};

export function can(roles: readonly Role[], permission: Permission): boolean {
  return roles.some((role) => ROLE_PERMISSIONS[role].includes(permission));
}
