type EnrollmentResult = {data: unknown; error: {code?: string} | null};

// Compatibility for installations still running the original recruiter migration.
// Never retry permission, identity, or database failures through a privileged path.
export async function enrollWithCompatibility(
  sessionEnrollment: () => PromiseLike<EnrollmentResult>,
  legacyEnrollment?: () => PromiseLike<EnrollmentResult>,
): Promise<EnrollmentResult> {
  const result = await sessionEnrollment();
  if (result.error?.code === "PGRST202" && legacyEnrollment) return await legacyEnrollment();
  return result;
}
