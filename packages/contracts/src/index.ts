import { z } from 'zod';

export const healthResponseSchema = z.strictObject({
  status: z.literal('ok'),
  service: z.literal('frame-api'),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const readinessResponseSchema = z.strictObject({
  status: z.literal('ready'),
  service: z.literal('frame-api'),
});
export type ReadinessResponse = z.infer<typeof readinessResponseSchema>;

// Current serialized codes, including generic HTTP_ERROR for database readiness 503.
export const apiErrorSchema = z.strictObject({
  error: z.strictObject({
    code: z.enum([
      'VALIDATION_ERROR',
      'INVALID_CURRENT_PASSWORD',
      'INVALID_EMAIL_ACTION',
      'EMAIL_VERIFICATION_REQUIRED',
      'EMAIL_ALREADY_REGISTERED',
      'PASSWORD_UNCHANGED',
      'UNAUTHENTICATED',
      'FORBIDDEN',
      'NOT_FOUND',
      'MOVIE_NOT_FOUND',
      'CONFLICT',
      'RATE_LIMITED',
      'INTERNAL_ERROR',
      'HTTP_ERROR',
      'CATALOG_UNAVAILABLE',
    ]),
    message: z.string().min(1),
    requestId: z
      .string()
      .regex(
        /^req_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      ),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

// Normalize before validating so HTTP input and persisted email use one policy.
const authEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .email()
  .describe(
    'Trimmed and lowercased before validation. OpenAPI length and format keywords cannot exactly model normalization.',
  );
export const displayNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .describe(
    'Outer whitespace is trimmed before validation. Existing Zod string bounds count Unicode code points, not UTF-16 code units; OpenAPI does not model trimming.',
  );
export const communityIdentitySchema = z.strictObject({
  communityDisplayName: displayNameSchema.nullable(),
});
export const communityIdentityInputSchema = z.strictObject({
  communityDisplayName: displayNameSchema,
});
export const communityReviewInputSchema = z.strictObject({
  rating: z.number().int().min(1).max(10),
  body: z.string().trim().min(1).max(5000),
  spoiler: z.boolean(),
});
export const communityReviewParamsSchema = z.strictObject({
  reviewId: z.uuid(),
});
export const communityListQuerySchema = z.strictObject({
  sort: z.enum(['top', 'latest']).default('top'),
  offset: z
    .string()
    .regex(/^(0|[1-9][0-9]{0,5})$/)
    .default('0'),
  limit: z
    .string()
    .regex(/^(?:[1-9]|10)$/)
    .default('10'),
});
export const communityPublishedReviewSchema = z.strictObject({
  id: z.uuid(),
  rating: z.number().int().min(1).max(10),
  body: z.string(),
  spoiler: z.boolean(),
  authorName: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  likeCount: z.number().int().nonnegative(),
  isOwn: z.boolean(),
  state: z.literal('PUBLISHED'),
  isLiked: z.boolean(),
  hasReported: z
    .boolean()
    .describe(
      'Whether the matching authenticated viewer previously reported this content, including resolved or dismissed reports. Always false for anonymous reads.',
    ),
  replyCount: z.number().int().nonnegative(),
});
export const communityDeletedReviewSchema =
  communityPublishedReviewSchema.extend({
    state: z.literal('DELETED'),
    rating: z.null(),
    body: z.null(),
    authorName: z.null(),
    spoiler: z.literal(false),
    isOwn: z.literal(false),
    isLiked: z.literal(false),
    hasReported: z.literal(false),
    likeCount: z.literal(0),
  });
export const communityReviewSchema = z.discriminatedUnion('state', [
  communityPublishedReviewSchema,
  communityDeletedReviewSchema,
]);
export const communityListSchema = z.strictObject({
  items: z.array(communityReviewSchema),
  viewerReview: communityPublishedReviewSchema.nullable(),
  viewerReviewHidden: z
    .boolean()
    .optional()
    .describe(
      'Only the matching authenticated viewer can learn that their own review is hidden. No hidden text or rating is returned.',
    ),
  average: z.number().nullable(),
  reviewCount: z.number().int().nonnegative(),
  threadCount: z.number().int().nonnegative(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export const communityDeleteSchema = z.strictObject({ deleted: z.boolean() });
export const communityReplyInputSchema = z.strictObject({
  body: z.string().trim().min(1).max(1000),
  spoiler: z.boolean(),
});
export const communityReplyParamsSchema = z.strictObject({ replyId: z.uuid() });
export const communityReplyListQuerySchema = communityListQuerySchema.omit({
  sort: true,
});
export const communityReplySchema = z.strictObject({
  id: z.uuid(),
  reviewId: z.uuid(),
  body: z.string(),
  spoiler: z.boolean(),
  authorName: z.string(),
  isOwn: z.boolean(),
  hasReported: z
    .boolean()
    .describe(
      'Whether the matching authenticated viewer previously reported this reply. Always false for anonymous reads.',
    ),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const communityReplyListSchema = z.strictObject({
  items: z.array(communityReplySchema),
  total: z.number().int().nonnegative(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export const communityLikeSchema = z.strictObject({
  reviewId: z.uuid(),
  likeCount: z.number().int().nonnegative(),
  isLiked: z.boolean(),
});
export const communityReplyMutationSchema = z.strictObject({
  reply: communityReplySchema.nullable(),
  reviewId: z.uuid(),
  replyCount: z.number().int().nonnegative(),
  threadDeleted: z.boolean(),
});
export const communityTargetKindSchema = z.enum(['REVIEW', 'REPLY']);
export const communityTargetParamsSchema = z.strictObject({
  kind: communityTargetKindSchema,
  targetId: z.uuid(),
});
export const communityReportReasonSchema = z.enum([
  'SPAM',
  'HARASSMENT',
  'INAPPROPRIATE',
  'SPOILERS',
  'OTHER',
]);
export const communityReportInputSchema = z.strictObject({
  reason: communityReportReasonSchema,
  details: z.string().trim().max(1000).optional(),
});
export const communityReportResultSchema = z.strictObject({
  submitted: z.literal(true),
});
export const communityReportParamsSchema = z.strictObject({
  reportId: z.uuid(),
});
export const communityModerationAccessSchema = z.strictObject({
  allowed: z.literal(true),
});
export const communityModerationInputSchema = z.strictObject({
  state: z.enum(['HIDDEN', 'PUBLISHED']),
});
export const communityModerationTargetSchema = z.strictObject({
  id: z.uuid(),
  kind: communityTargetKindSchema,
  reviewId: z.uuid(),
  movieId: z.number().int(),
  parentState: z.enum(['PUBLISHED', 'HIDDEN', 'DELETED']),
  state: z.enum(['PUBLISHED', 'HIDDEN']),
  body: z.string(),
  authorName: z.string(),
  rating: z.number().nullable(),
  spoiler: z.boolean(),
});
export const communityModerationReportSchema = z.strictObject({
  id: z.uuid(),
  reason: communityReportReasonSchema,
  details: z.string().nullable(),
  createdAt: z.iso.datetime(),
  target: communityModerationTargetSchema,
});
export const communityModerationReportsSchema = z.strictObject({
  items: z.array(communityModerationReportSchema),
  total: z.number().int().nonnegative(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export const communityModerationHiddenQuerySchema =
  communityReplyListQuerySchema.extend({ kind: communityTargetKindSchema });
export const communityModerationHiddenSchema = z.strictObject({
  items: z.array(communityModerationTargetSchema),
  total: z.number().int().nonnegative(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export const communityModerationHistorySchema = z.strictObject({
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      action: z.enum(['DISMISS', 'HIDE', 'RESTORE']),
      kind: communityTargetKindSchema,
      targetId: z.uuid().nullable(),
      administratorPresent: z.boolean(),
      reason: communityReportReasonSchema.nullable(),
      createdAt: z.iso.datetime(),
    }),
  ),
  total: z.number().int().nonnegative(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export const communityModerationResultSchema = z.strictObject({
  movieId: z.number().int(),
  reviewId: z.uuid(),
});
// Count UTF-8 bytes without a Node or browser-specific dependency.
const utf8Length = (value: string) => {
  let bytes = 0;
  for (const char of value) {
    const code = char.codePointAt(0)!;
    if (code >= 0xd800 && code <= 0xdfff) return Infinity;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }
  return bytes;
};
const loginPassword = z
  .string()
  .min(1)
  .max(128)
  .refine(
    (value) => value.length <= 128,
    'Password must contain at most 128 UTF-16 code units.',
  )
  .refine(
    (value) => utf8Length(value) <= 512,
    'Password must be valid UTF-8 and at most 512 bytes.',
  )
  .describe(
    'Preserved exactly; 1–128 UTF-16 code units, valid Unicode, and at most 512 UTF-8 bytes. OpenAPI lengths count Unicode code points and do not encode byte limits or invalid-surrogate rejection.',
  );
const registrationPassword = loginPassword
  .refine(
    (value) => value.length >= 12,
    'Password must contain at least 12 UTF-16 code units.',
  )
  .meta({ minLength: 12 })
  .describe(
    'Preserved exactly; 12–128 UTF-16 code units, valid Unicode, and at most 512 UTF-8 bytes. OpenAPI lengths count Unicode code points and do not encode byte limits or invalid-surrogate rejection.',
  );
export const registerRequestSchema = z.strictObject({
  email: authEmail,
  displayName: displayNameSchema,
  next: z
    .string()
    .refine((value) => validatedAuthDestination(value) !== null)
    .optional(),
});
export const loginRequestSchema = z.strictObject({
  email: authEmail,
  password: loginPassword,
});
export const changePasswordRequestSchema = z.strictObject({
  currentPassword: loginPassword,
  newPassword: registrationPassword,
});
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;
export const deleteAccountRequestSchema = z.discriminatedUnion('method', [
  z.strictObject({ method: z.literal('password'), password: loginPassword }),
  z.strictObject({
    method: z.literal('email'),
    code: z.string().regex(/^[A-Za-z0-9_-]{12}$/),
  }),
]);
export type DeleteAccountRequest = z.infer<typeof deleteAccountRequestSchema>;
export const updateProfileRequestSchema = z.strictObject({
  displayName: displayNameSchema,
});
export type UpdateProfileRequest = z.infer<typeof updateProfileRequestSchema>;
export const logoutRequestSchema = z.strictObject({});
// Canonical ordering is password, then google; reject duplicate/reordered wire data.
export const authenticationSchema = z.strictObject({
  providers: z
    .array(z.enum(['password', 'google']))
    .refine(
      (providers) =>
        providers.join(',') ===
        ['password', 'google']
          .filter((provider) =>
            providers.includes(provider as 'password' | 'google'),
          )
          .join(','),
      'Providers must be unique and in canonical order.',
    )
    .describe(
      'Unique providers ordered password then google; ordering and uniqueness are runtime-validated.',
    ),
  canChangePassword: z.boolean(),
});
// Provider-controlled metadata only; never a client avatar-mutation contract.
const googleAvatarAddress = z.url({
  protocol: /^https$/,
  hostname: /^(lh3|lh4)\.googleusercontent\.com$/,
});
export const googleAvatarUrlSchema = z
  .string()
  .max(2048)
  .refine(
    (value) =>
      googleAvatarAddress.safeParse(value).success &&
      // z.url performs real URL parsing. Reject URL-parser repairs and authority extras.
      /^https:\/\/lh[34]\.googleusercontent\.com(?::443)?\//i.test(value) &&
      !/[\s\\\u0000-\u001f\u007f]/u.test(value) &&
      !value.includes('#') &&
      !/%(?![0-9a-f]{2})/i.test(value),
  )
  .describe(
    'Optional provider picture: HTTPS, exact lh3/lh4.googleusercontent.com hosts, default port, no credentials, fragment, whitespace or backslash; maximum 2048 characters. Opaque path/query preserved.',
  );
export const publicUserSchema = z.strictObject({
  id: z.uuid(),
  email: z.email().max(254),
  displayName: z.string().min(1).max(100),
  avatarUrl: googleAvatarUrlSchema.nullable(),
  authentication: authenticationSchema,
});
export type PublicUser = z.infer<typeof publicUserSchema>;
export const authResponseSchema = z.strictObject({ user: publicUserSchema });
export type RegisterRequest = z.infer<typeof registerRequestSchema>;
export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type AuthResponse = z.infer<typeof authResponseSchema>;
export const googleOAuthAvailabilitySchema = z.strictObject({
  available: z.boolean(),
});
export const googleOAuthErrorSchema = z.enum([
  'oauth_cancelled',
  'oauth_expired',
  'oauth_conflict',
  'oauth_unavailable',
  'oauth_failed',
]);
export const googleOAuthSourceSchema = z.enum(['login', 'register']);
export const googleOAuthContracts = {
  start: {
    method: 'get',
    path: '/api/v1/auth/google',
    operationId: 'startGoogleOAuth',
  },
  callback: {
    method: 'get',
    path: '/api/v1/auth/google/callback',
    operationId: 'googleOAuthCallback',
  },
  availability: {
    method: 'get',
    path: '/api/v1/auth/google/availability',
    operationId: 'googleOAuthAvailability',
    response: googleOAuthAvailabilitySchema,
  },
} as const;
export const emailAddressRequestSchema = z.strictObject({ email: authEmail });
export const emailActionRequestSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  password: registrationPassword,
});
export type EmailAddressRequest = z.infer<typeof emailAddressRequestSchema>;
export type EmailActionRequest = z.infer<typeof emailActionRequestSchema>;
export const registrationPendingSchema = z.strictObject({
  status: z.literal('verification_pending'),
  transaction: z.uuid().optional(),
});
export const registrationResponseSchema = registrationPendingSchema;
export const emailVerificationResponseSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('registered'),
    user: authResponseSchema.shape.user,
  }),
  z.strictObject({ status: z.literal('verified') }),
]);
export const emailAcceptedSchema = z.strictObject({
  status: z.literal('accepted'),
  transaction: z.uuid().optional(),
});
export const registrationResendSchema = emailAddressRequestSchema.extend({
  next: registerRequestSchema.shape.next,
});
export const emailStatusSchema = z.strictObject({
  available: z.boolean(),
  verified: z.boolean(),
  passwordAccount: z.boolean(),
});
export const registrationReferenceSchema = z.strictObject({
  transaction: z.uuid(),
});
export const registrationStatusSchema = z.strictObject({
  transaction: z.uuid(),
  status: z.enum(['pending', 'verified', 'completed']),
  next: z.string().refine((value) => validatedAuthDestination(value) !== null),
  userId: z.uuid().optional(),
});
export const registrationProofSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export const registrationCompletionSchema = registrationReferenceSchema.extend({
  password: registrationPassword,
});
export const registrationCompletedSchema = authResponseSchema.extend({
  next: registrationStatusSchema.shape.next,
});
export const emailContracts = {
  registrationStatus: {
    method: 'post',
    path: '/api/v1/auth/registration/status',
    operationId: 'registrationStatus',
    request: registrationReferenceSchema,
    response: registrationStatusSchema,
    successStatus: 200,
  },
  registrationVerify: {
    method: 'post',
    path: '/api/v1/auth/registration/verify',
    operationId: 'verifyRegistration',
    request: registrationProofSchema,
    response: registrationStatusSchema,
    successStatus: 200,
  },
  registrationComplete: {
    method: 'post',
    path: '/api/v1/auth/registration/complete',
    operationId: 'completeRegistration',
    request: registrationCompletionSchema,
    response: registrationCompletedSchema,
    successStatus: 200,
  },
  availability: {
    method: 'get',
    path: '/api/v1/auth/email/availability',
    operationId: 'emailAvailability',
    response: googleOAuthAvailabilitySchema,
    successStatus: 200,
  },
  status: {
    method: 'get',
    path: '/api/v1/me/email',
    operationId: 'currentEmailStatus',
    response: emailStatusSchema,
    successStatus: 200,
  },
  resend: {
    method: 'post',
    path: '/api/v1/auth/email/resend',
    operationId: 'resendVerification',
    request: registrationResendSchema,
    response: emailAcceptedSchema,
    successStatus: 202,
  },
  forgot: {
    method: 'post',
    path: '/api/v1/auth/password/forgot',
    operationId: 'forgotPassword',
    request: emailAddressRequestSchema,
    response: emailAcceptedSchema,
    successStatus: 202,
  },
  verify: {
    method: 'post',
    path: '/api/v1/auth/email/verify',
    operationId: 'verifyEmail',
    request: emailActionRequestSchema,
    response: emailVerificationResponseSchema,
    successStatus: 200,
  },
  reset: {
    method: 'post',
    path: '/api/v1/auth/password/reset',
    operationId: 'resetPassword',
    request: emailActionRequestSchema,
    successStatus: 204,
  },
} as const;
// Authentication route descriptors shared by API and clients.
export const authContracts = {
  register: {
    method: 'post',
    path: '/api/v1/auth/register',
    operationId: 'register',
    request: registerRequestSchema,
    response: registrationResponseSchema,
    successStatus: 201,
  },
  login: {
    method: 'post',
    path: '/api/v1/auth/login',
    operationId: 'login',
    request: loginRequestSchema,
    response: authResponseSchema,
    successStatus: 200,
  },
  logout: {
    method: 'post',
    path: '/api/v1/auth/logout',
    operationId: 'logout',
    request: logoutRequestSchema,
    successStatus: 204,
  },
  me: {
    method: 'get',
    path: '/api/v1/me',
    operationId: 'getCurrentUser',
    response: authResponseSchema,
    successStatus: 200,
  },
} as const;

const preferredGenreIdsSchema = z
  .array(z.number().int().positive().max(2147483647))
  .max(3)
  .refine(
    (ids) => new Set(ids).size === ids.length,
    'Genre IDs must be unique',
  );
export const updateGenrePreferencesRequestSchema = z.strictObject({
  genreIds: preferredGenreIdsSchema,
});
export const genrePreferencesResponseSchema = z.strictObject({
  genreIds: preferredGenreIdsSchema.refine(
    (ids) => ids.every((id, index) => index === 0 || ids[index - 1]! < id),
    'Genre IDs must be in ascending order',
  ),
});
export type UpdateGenrePreferencesRequest = z.infer<
  typeof updateGenrePreferencesRequestSchema
>;
export type GenrePreferencesResponse = z.infer<
  typeof genrePreferencesResponseSchema
>;

export const userContracts = {
  getGenrePreferences: {
    method: 'get',
    path: '/api/v1/me/genre-preferences',
    operationId: 'getGenrePreferences',
    response: genrePreferencesResponseSchema,
    successStatus: 200,
  },
  updateGenrePreferences: {
    method: 'put',
    path: '/api/v1/me/genre-preferences',
    operationId: 'updateGenrePreferences',
    request: updateGenrePreferencesRequestSchema,
    response: genrePreferencesResponseSchema,
    successStatus: 200,
  },
  deletionChallenge: {
    method: 'post',
    path: '/api/v1/me/deletion-challenge',
    operationId: 'requestDeletionChallenge',
    request: z.strictObject({}),
    successStatus: 204,
  },
  deleteAccount: {
    method: 'delete',
    path: '/api/v1/me',
    operationId: 'deleteCurrentUser',
    request: deleteAccountRequestSchema,
    successStatus: 204,
  },
  changePassword: {
    method: 'post',
    path: '/api/v1/me/password',
    operationId: 'changeCurrentUserPassword',
    request: changePasswordRequestSchema,
    successStatus: 204,
  },
  updateProfile: {
    method: 'patch',
    path: '/api/v1/me',
    operationId: 'updateCurrentUserProfile',
    request: updateProfileRequestSchema,
    response: authResponseSchema,
    successStatus: 200,
  },
} as const;

// Route metadata is transport-only. Real HTTP tests bind these declarations to Nest.
export const healthContract = {
  method: 'get',
  path: '/api/v1/health',
  operationId: 'getHealth',
  response: healthResponseSchema,
} as const;
export const readinessContract = {
  method: 'get',
  path: '/api/v1/ready',
  operationId: 'getReadiness',
  response: readinessResponseSchema,
} as const;

const identity = z.number().int().positive().max(2147483647);
const text = z.string().trim().min(1);
const url = z.url({ protocol: /^https$/ });
export const genreSchema = z.strictObject({ id: identity, name: text });
export type Genre = z.infer<typeof genreSchema>;
export const movieSummarySchema = z.strictObject({
  id: identity,
  source: z.literal('tmdb'),
  title: text,
  releaseDate: z.iso.date().nullable(),
  posterUrl: url.nullable(),
  backdropUrl: url.nullable(),
  genreIds: z.array(identity),
  voteAverage: z.number().min(0).max(10).nullable(),
  voteCount: z.number().int().nonnegative(),
  overview: text.nullable(),
  externalUrl: url,
  attribution: z.strictObject({ provider: z.literal('tmdb'), sourceUrl: url }),
});
export type MovieSummary = z.infer<typeof movieSummarySchema>;
export const recommendationQuerySchema = z.strictObject({
  sourcePage: z
    .string()
    .regex(/^[1-3]$/)
    .default('1'),
  limit: z
    .string()
    .regex(/^(?:[1-9]|1[0-9]|2[0-4])$/)
    .default('12'),
  excludeIds: z
    .string()
    .max(791)
    .regex(/^(?:[1-9]\d{0,9}(?:,[1-9]\d{0,9}){0,71})?$/)
    .refine((value) => {
      const ids = value ? value.split(',').map(Number) : [];
      return (
        ids.every((id) => id <= 2147483647) && new Set(ids).size === ids.length
      );
    }, 'Exclude up to 72 unique valid movie IDs')
    .optional()
    .describe(
      'Optional comma-separated unique positive movie IDs (maximum 72, IDs <= 2147483647); empty means none. Client sends ascending order. Applied after scoring, before selection.',
    ),
});
export const recommendationReasonSchema = z.discriminatedUnion('code', [
  z.strictObject({ code: z.literal('EXPLICIT_GENRE'), genreId: identity }),
  z.strictObject({ code: z.literal('BEHAVIORAL_GENRE'), genreId: identity }),
  z.strictObject({
    code: z.literal('FAVORITE_SEED'),
    tmdbMovieId: identity,
    title: text.nullable(),
  }),
  z.strictObject({
    code: z.literal('HIGH_RATING_SEED'),
    tmdbMovieId: identity,
    title: text.nullable(),
  }),
  ...(['TRENDING', 'POPULAR', 'AUDIENCE_QUALITY', 'GENERIC'] as const).map(
    (code) => z.strictObject({ code: z.literal(code) }),
  ),
]);
export const recommendationResponseSchema = z
  .strictObject({
    items: z
      .array(
        z.strictObject({
          movie: movieSummarySchema,
          reason: recommendationReasonSchema,
        }),
      )
      .max(24),
    limit: z.number().int().min(1).max(24),
    mode: z.enum(['personalized', 'negative_only', 'generic']),
    completeness: z.enum(['complete', 'partial']),
    nextSourcePage: z
      .number()
      .int()
      .min(1)
      .max(3)
      .nullable()
      .describe(
        'Current window for unused results or partial retry, next window when available, or null for bounded exhaustion. Does not guarantee eligible films.',
      ),
  })
  .refine(
    (value) =>
      value.items.length <= value.limit &&
      new Set(value.items.map((item) => item.movie.id)).size ===
        value.items.length,
    'Recommendation items must be unique and within the requested limit',
  );
export type RecommendationQuery = z.infer<typeof recommendationQuerySchema>;
export type RecommendationReason = z.infer<typeof recommendationReasonSchema>;
export type RecommendationResponse = z.infer<
  typeof recommendationResponseSchema
>;
export const recommendationContract = {
  method: 'get',
  path: '/api/v1/me/recommendations',
  operationId: 'getRecommendations',
  query: recommendationQuerySchema,
  response: recommendationResponseSchema,
} as const;
const person = z.strictObject({ id: identity, name: text });
export const movieDetailSchema = movieSummarySchema.extend({
  genres: z.array(genreSchema),
  originalTitle: text.nullable(),
  runtimeMinutes: z.number().int().positive().nullable(),
  directors: z.array(person),
  cast: z.array(
    person.extend({ character: text.nullable(), profileUrl: url.nullable() }),
  ),
  countries: z.array(
    z.strictObject({ code: z.string().regex(/^[A-Z]{2}$/), name: text }),
  ),
  languages: z.array(
    z.strictObject({
      code: z.string().regex(/^[a-z]{2}$/),
      name: text.nullable(),
    }),
  ),
  budgetUsd: z.number().int().positive().nullable(),
  revenueUsd: z.number().int().positive().nullable(),
  trailerUrl: url.nullable(),
  externalLinks: z.array(z.strictObject({ label: text, url })),
});
export type MovieDetail = z.infer<typeof movieDetailSchema>;
export const moviePageSchema = z
  .strictObject({
    items: z.array(movieSummarySchema).max(20),
    page: z.number().int().positive().max(500),
    pageSize: z.literal(20),
    totalPages: z.number().int().min(0),
    totalResults: z.number().int().min(0),
  })
  .refine(
    (page) =>
      page.totalResults === 0
        ? page.totalPages === 0 && page.items.length === 0
        : page.totalPages > 0 && page.items.length <= page.totalResults,
    'Zero results require zero pages and no items; positive results require positive pages, and items cannot exceed the result total.',
  )
  .describe(
    'Provider totals do not imply page accessibility. Runtime cross-field validation additionally requires zero results to have zero pages/no items, positive results to have positive pages, and items not to exceed totalResults. These cross-field rules are not encoded by the OpenAPI generator.',
  );
export type MoviePage = z.infer<typeof moviePageSchema>;
export const genresResponseSchema = z.strictObject({
  items: z.array(genreSchema),
});
export type GenresResponse = z.infer<typeof genresResponseSchema>;
// HTTP strings stay strings in OpenAPI; pipes return the same validated representation.
export const searchQuerySchema = z.strictObject({
  q: z.string().trim().min(1).max(200),
  page: z
    .string()
    .regex(/^(?:[1-9]|[1-9][0-9]|[1-4][0-9]{2}|500)$/)
    .default('1'),
});
export type SearchQuery = z.infer<typeof searchQuerySchema>;
export const trendingQuerySchema = z.strictObject({
  timeWindow: z.enum(['day', 'week']).default('week'),
  page: z.literal('1').default('1'),
});
export const popularQuerySchema = z.strictObject({
  page: z
    .string()
    .regex(/^(?:[1-9]|[1-9][0-9]|[1-4][0-9]{2}|500)$/)
    .default('1'),
});
// Decimal partitions of 1..2147483647, with no leading zeros. The same pattern
// is emitted into OpenAPI; there is no runtime-only numeric upper-bound refine.
const movieIdPattern =
  /^(?:[1-9][0-9]{0,8}|1[0-9]{9}|20[0-9]{8}|21[0-3][0-9]{7}|214[0-6][0-9]{6}|2147[0-3][0-9]{5}|21474[0-7][0-9]{4}|214748[0-2][0-9]{3}|2147483[0-5][0-9]{2}|21474836[0-3][0-9]|214748364[0-7])$/;
export const movieParamsSchema = z.strictObject({
  tmdbMovieId: z
    .string()
    .regex(movieIdPattern)
    .describe('Positive TMDB int32 movie ID (1–2147483647).'),
});
// Library mutation input is intentionally independent of catalog availability.
// State-dependent validation is also required atomically at the database write.
export const libraryPatchSchema = z
  .strictObject({
    inWatchlist: z.boolean().optional(),
    isFavorite: z.boolean().optional(),
    isWatched: z.boolean().optional(),
    viewedOn: z.iso.date().nullable().optional(),
  })
  .refine(
    (value) => Object.values(value).some((field) => field !== undefined),
    {
      message: 'At least one field is required.',
    },
  )
  .refine((value) => !(value.isWatched === false && value.viewedOn != null), {
    message: 'A viewing date requires watched membership.',
  })
  .refine(
    (value) =>
      value.viewedOn == null ||
      value.viewedOn <= new Date().toISOString().slice(0, 10),
    { message: 'Viewing date cannot be in the future.' },
  );
export type LibraryPatch = z.infer<typeof libraryPatchSchema>;

export const libraryRemovalSchema = z.discriminatedUnion('scope', [
  z.strictObject({
    collection: z.enum(['watchlist', 'favorites', 'watched']),
    scope: z.literal('selected'),
    movieIds: z.array(identity).min(1).max(100),
  }),
  z.strictObject({
    collection: z.enum(['watchlist', 'favorites', 'watched']),
    scope: z.literal('all'),
  }),
]);
export type LibraryRemoval = z.infer<typeof libraryRemovalSchema>;
export const libraryRemovalResponseSchema = z.strictObject({
  removedCount: z.number().int().nonnegative(),
});

export const libraryMembershipSchema = z.strictObject({
  tmdbMovieId: identity,
  inWatchlist: z.boolean(),
  isFavorite: z.boolean(),
  isWatched: z.boolean(),
  viewedOn: z.iso.date().nullable(),
});
export const libraryMembershipsQuerySchema = z.strictObject({
  ids: z
    .string()
    .max(1099)
    .refine((value) => {
      const ids = value.split(',');
      return (
        ids.length > 0 &&
        ids.length <= 100 &&
        ids.every((id) => movieIdPattern.test(id))
      );
    }, 'Supply 1 to 100 comma-separated TMDB movie IDs.'),
});
export const libraryMembershipsResponseSchema = z.strictObject({
  items: z.array(libraryMembershipSchema).max(100),
});
export const libraryCollectionQuerySchema = z
  .strictObject({
    collection: z.enum(['watchlist', 'favorites', 'watched']),
    page: popularQuerySchema.shape.page,
    q: z.string().trim().min(1).max(200).optional(),
    genreId: movieParamsSchema.shape.tmdbMovieId.optional(),
    sort: z.enum(['updated', 'viewed', 'title', 'release']).default('updated'),
  })
  .refine(
    (query) => query.sort !== 'viewed' || query.collection === 'watched',
    { message: 'Viewing date sort requires the watched collection.' },
  );
export const libraryEntrySchema = libraryMembershipSchema.extend({
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const libraryCollectionResponseSchema = z.strictObject({
  items: z
    .array(
      libraryEntrySchema.extend({
        movie: movieSummarySchema.nullable(),
        catalogStatus: z.enum(['live', 'removed', 'unavailable']),
      }),
    )
    .max(20),
  page: z.number().int().min(1).max(500),
  pageSize: z.literal(20),
  total: z.number().int().nonnegative(),
});
// Account precondition only: ownership always comes from the authenticated session.
export const libraryIdentityHeadersSchema = z.object({
  'x-frame-expected-user-id': z
    .uuid()
    .describe(
      'Required expected account ID from the active authentication context. Missing or malformed: 400 VALIDATION_ERROR. Session account mismatch: 401 UNAUTHENTICATED, before Library reads or writes. This is not a credential or a session-generation identifier.',
    ),
});
export const libraryContracts = {
  remove: {
    method: 'post',
    path: '/api/v1/me/library/remove',
    operationId: 'removeLibraryMemberships',
    headers: libraryIdentityHeadersSchema,
    request: libraryRemovalSchema,
    response: libraryRemovalResponseSchema,
  },
  collection: {
    method: 'get',
    path: '/api/v1/me/library',
    operationId: 'getLibraryCollection',
    headers: libraryIdentityHeadersSchema,
    query: libraryCollectionQuerySchema,
    response: libraryCollectionResponseSchema,
  },
  memberships: {
    method: 'get',
    path: '/api/v1/me/library/memberships',
    operationId: 'getLibraryMemberships',
    headers: libraryIdentityHeadersSchema,
    query: libraryMembershipsQuerySchema,
    response: libraryMembershipsResponseSchema,
  },
  patch: {
    method: 'patch',
    path: '/api/v1/me/library/{tmdbMovieId}',
    operationId: 'patchLibraryMembership',
    headers: libraryIdentityHeadersSchema,
    params: movieParamsSchema,
    request: libraryPatchSchema,
    response: libraryMembershipSchema,
  },
} as const;
export type LibraryCollectionQuery = z.infer<
  typeof libraryCollectionQuerySchema
>;
export type LibraryMembershipsQuery = z.infer<
  typeof libraryMembershipsQuerySchema
>;
// Native GET empty optional controls mean unset. Arrays remain invalid.
const optionalGenre = z
  .string()
  .regex(movieIdPattern)
  .or(z.literal(''))
  .optional();
const discoverYearPattern = /^(?:18[0-9]{2}|19[0-9]{2}|20[0-9]{2}|2100)$/;
const optionalYear = z
  .string()
  .regex(discoverYearPattern)
  .or(z.literal(''))
  .optional();
export const discoverSortSchema = z.enum(['popular', 'newest', 'rated']);
export const discoverQuerySchema = z
  .strictObject({
    genreId: optionalGenre.describe(
      'Single current Genre ID; membership validated by the API. Empty means unset.',
    ),
    yearFrom: optionalYear.describe(
      'Inclusive primary release year, 1800–2100. Empty means unset.',
    ),
    yearTo: optionalYear.describe(
      'Inclusive primary release year, 1800–2100. Empty means unset.',
    ),
    sort: discoverSortSchema
      .default('popular')
      .describe(
        'popular: popularity.desc; newest: primary_release_date.desc including upcoming; rated: vote_average.desc with vote_count.gte=100.',
      ),
    page: z
      .string()
      .regex(/^(?:[1-9]|[1-9][0-9]|[1-4][0-9]{2}|500)$/)
      .default('1'),
  })
  .refine(
    (query) =>
      !query.yearFrom ||
      !query.yearTo ||
      !discoverYearPattern.test(query.yearFrom) ||
      !discoverYearPattern.test(query.yearTo) ||
      query.yearFrom <= query.yearTo,
    {
      message: 'From year must be earlier than or equal to To year.',
      path: ['yearTo'],
    },
  );
export type DiscoverQuery = z.infer<typeof discoverQuerySchema>;
export const emptyQuerySchema = z.strictObject({});
export type TrendingQuery = z.infer<typeof trendingQuerySchema>;
export type PopularQuery = z.infer<typeof popularQuerySchema>;
export type MovieParams = z.infer<typeof movieParamsSchema>;
export const catalogContracts = {
  discover: {
    method: 'get',
    path: '/api/v1/movies/discover',
    operationId: 'discoverMovies',
    query: discoverQuerySchema,
    response: moviePageSchema,
  },
  search: {
    method: 'get',
    path: '/api/v1/movies/search',
    operationId: 'searchMovies',
    query: searchQuerySchema,
    response: moviePageSchema,
  },
  trending: {
    method: 'get',
    path: '/api/v1/movies/trending',
    operationId: 'getTrendingMovies',
    query: trendingQuerySchema,
    response: moviePageSchema,
  },
  popular: {
    method: 'get',
    path: '/api/v1/movies/popular',
    operationId: 'getPopularMovies',
    query: popularQuerySchema,
    response: moviePageSchema,
  },
  genres: {
    method: 'get',
    path: '/api/v1/genres',
    operationId: 'getGenres',
    query: emptyQuerySchema,
    response: genresResponseSchema,
  },
  detail: {
    method: 'get',
    path: '/api/v1/movies/{tmdbMovieId}',
    operationId: 'getMovieDetail',
    params: movieParamsSchema,
    query: emptyQuerySchema,
    response: movieDetailSchema,
  },
} as const;

// Journal records are independent; character limits count Unicode code points,
// matching PostgreSQL char_length rather than JavaScript UTF-16 code units.
const reviewBodySchema = z
  .string()
  .trim()
  .min(1)
  .max(5000)
  .refine((body) => {
    const length = Array.from(body).length;
    return (
      length >= 1 &&
      length <= 5000 &&
      !body.includes('\u0000') &&
      !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
        body,
      )
    );
  }, 'Review must contain 1–5,000 Unicode characters after trimming and valid text.')
  .describe(
    'Plain text, trimmed; 1–5,000 Unicode code points. Line breaks are preserved.',
  );
export const ratingInputSchema = z.strictObject({
  score: z.number().int().min(1).max(10),
});
export const reviewInputSchema = z.strictObject({ body: reviewBodySchema });
export const ratingRecordSchema = z.strictObject({
  tmdbMovieId: identity,
  score: z.number().int().min(1).max(10),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const reviewRecordSchema = z.strictObject({
  tmdbMovieId: identity,
  body: reviewBodySchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const journalResponseSchema = z.strictObject({
  rating: ratingRecordSchema.nullable(),
  review: reviewRecordSchema.nullable(),
});
export const journalHistoryQuerySchema = z.strictObject({
  page: popularQuerySchema.shape.page,
  sort: z.enum(['updated', 'score']).default('updated'),
});
export const reviewHistoryQuerySchema = z.strictObject({
  page: popularQuerySchema.shape.page,
  sort: z.literal('updated').default('updated'),
});
const journalMetadataSchema = z.strictObject({
  movie: movieSummarySchema.nullable(),
  catalogStatus: z.enum(['live', 'removed', 'unavailable']),
});
const journalPage = {
  page: z.number().int().min(1).max(500),
  pageSize: z.literal(20),
  totalPages: z.number().int().nonnegative(),
  totalResults: z.number().int().nonnegative(),
};
export const ratingHistoryResponseSchema = z.strictObject({
  ...journalPage,
  items: z
    .array(ratingRecordSchema.extend(journalMetadataSchema.shape))
    .max(20),
});
export const reviewHistoryResponseSchema = z.strictObject({
  ...journalPage,
  items: z
    .array(
      reviewRecordSchema.extend({
        ...journalMetadataSchema.shape,
        rating: ratingRecordSchema.nullable(),
      }),
    )
    .max(20),
});
export const journalDeleteResponseSchema = z.strictObject({
  deleted: z.boolean(),
});
export const journalContracts = {
  journal: {
    method: 'get',
    path: '/api/v1/me/journal/{tmdbMovieId}',
    operationId: 'getJournalMovie',
    headers: libraryIdentityHeadersSchema,
    params: movieParamsSchema,
    query: emptyQuerySchema,
    response: journalResponseSchema,
  },
  ratings: {
    method: 'get',
    path: '/api/v1/me/ratings',
    operationId: 'getRatings',
    headers: libraryIdentityHeadersSchema,
    query: journalHistoryQuerySchema,
    response: ratingHistoryResponseSchema,
  },
  putRating: {
    method: 'put',
    path: '/api/v1/me/ratings/{tmdbMovieId}',
    operationId: 'putRating',
    headers: libraryIdentityHeadersSchema,
    params: movieParamsSchema,
    query: emptyQuerySchema,
    request: ratingInputSchema,
    response: ratingRecordSchema,
  },
  deleteRating: {
    method: 'delete',
    path: '/api/v1/me/ratings/{tmdbMovieId}',
    operationId: 'deleteRating',
    headers: libraryIdentityHeadersSchema,
    params: movieParamsSchema,
    query: emptyQuerySchema,
    response: journalDeleteResponseSchema,
  },
  reviews: {
    method: 'get',
    path: '/api/v1/me/reviews',
    operationId: 'getReviews',
    headers: libraryIdentityHeadersSchema,
    query: reviewHistoryQuerySchema,
    response: reviewHistoryResponseSchema,
  },
  putReview: {
    method: 'put',
    path: '/api/v1/me/reviews/{tmdbMovieId}',
    operationId: 'putReview',
    headers: libraryIdentityHeadersSchema,
    params: movieParamsSchema,
    query: emptyQuerySchema,
    request: reviewInputSchema,
    response: reviewRecordSchema,
  },
  deleteReview: {
    method: 'delete',
    path: '/api/v1/me/reviews/{tmdbMovieId}',
    operationId: 'deleteReview',
    headers: libraryIdentityHeadersSchema,
    params: movieParamsSchema,
    query: emptyQuerySchema,
    response: journalDeleteResponseSchema,
  },
} as const;
export type RatingInput = z.infer<typeof ratingInputSchema>;
export type ReviewInput = z.infer<typeof reviewInputSchema>;
export type JournalHistoryQuery = z.infer<typeof journalHistoryQuerySchema>;
export type ReviewHistoryQuery = z.infer<typeof reviewHistoryQuerySchema>;

/** Only FRAME browsing views are retained; never credentials or mutation intent. */
export function validatedAuthDestination(value: unknown): string | null {
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    /[\\#\s\u0000-\u001f]/u.test(value)
  )
    return null;
  let url: URL;
  try {
    url = new URL(value, 'https://frame.invalid');
  } catch {
    return null;
  }
  if (url.origin !== 'https://frame.invalid') return null;
  if (
    [...url.searchParams.keys()].some(
      (key) => url.searchParams.getAll(key).length !== 1,
    )
  )
    return null;
  if ((url.pathname === '/' || url.pathname === '/for-you') && !url.search)
    return url.pathname;
  const input = Object.fromEntries(url.searchParams);
  const { view, ...journal } = input;
  const valid =
    url.pathname === '/library'
      ? view === 'ratings'
        ? journalHistoryQuerySchema.safeParse(journal).success
        : view === 'reviews'
          ? reviewHistoryQuerySchema.safeParse(journal).success
          : libraryCollectionQuerySchema.safeParse({
              collection: 'watchlist',
              ...input,
            }).success
      : url.pathname === '/discover'
        ? discoverQuerySchema.safeParse(input).success
        : url.pathname === '/search'
          ? !url.search || searchQuerySchema.safeParse(input).success
          : /^\/movies\/[1-9]\d*$/.test(url.pathname) &&
            !url.search &&
            movieParamsSchema.safeParse({ tmdbMovieId: url.pathname.slice(8) })
              .success;
  return valid ? `${url.pathname}${url.search}` : null;
}
