const { z } = require('zod');
const {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
  extendZodWithOpenApi,
} = require('@asteasolutions/zod-to-openapi');
const SwaggerParser = require('@apidevtools/swagger-parser');
// The generator must extend Zod before schemas are constructed in this CLI process.
extendZodWithOpenApi(z);
const {
  healthContract,
  readinessContract,
  apiErrorSchema,
  catalogContracts,
  authContracts,
  emailContracts,
  userContracts,
  recommendationContract,
  libraryContracts,
  journalContracts,
  googleOAuthContracts,
  googleOAuthSourceSchema,
  libraryIdentityHeadersSchema,
  emptyQuerySchema,
  communityIdentitySchema,
  communityIdentityInputSchema,
  communityReviewInputSchema,
  communityReviewParamsSchema,
  communityListQuerySchema,
  communityListSchema,
  communityReviewSchema,
  communityDeleteSchema,
  communityLikeSchema,
  communityReplyParamsSchema,
  communityReplyInputSchema,
  communityReplyListQuerySchema,
  communityReplyListSchema,
  communityReplyMutationSchema,
  communityTargetParamsSchema,
  communityReportInputSchema,
  communityReportResultSchema,
  communityModerationAccessSchema,
  communityModerationReportsSchema,
  communityModerationHiddenQuerySchema,
  communityModerationHiddenSchema,
  communityModerationHistorySchema,
  communityModerationInputSchema,
  communityModerationResultSchema,
  communityReportParamsSchema,
  movieParamsSchema,
} = require('@frame/contracts');

function generateOpenApi() {
  const registry = new OpenAPIRegistry();
  const health = registry.register('HealthResponse', healthContract.response);
  const ready = registry.register(
    'ReadinessResponse',
    readinessContract.response,
  );
  const error = registry.register('ApiError', apiErrorSchema);
  const authUser = registry.register('AuthResponse', authContracts.me.response);
  registry.registerComponent('securitySchemes', 'SessionCookie', {
    type: 'apiKey',
    in: 'cookie',
    name: '__Host-frame_session',
    description: 'Opaque session cookie; local HTTP uses frame_session.',
  });
  registry.register('RequestId', apiErrorSchema.shape.error.shape.requestId);
  const cache = {
    'Cache-Control': {
      description: 'Responses are never cached.',
      schema: { type: 'string', const: 'no-store' },
    },
  };
  const errorResponse = (description) => ({
    description,
    headers: {
      ...cache,
      'X-Request-Id': { schema: { $ref: '#/components/schemas/RequestId' } },
    },
    content: { 'application/json': { schema: error } },
  });
  // This documents unmatched URLs without inventing a concrete route.
  registry.registerComponent('responses', 'NotFound', {
    ...errorResponse('Unmatched API route: HTTP 404, code NOT_FOUND.'),
    content: {
      'application/json': { schema: { $ref: '#/components/schemas/ApiError' } },
    },
  });
  for (const [contract, schema] of [
    [healthContract, health],
    [readinessContract, ready],
  ]) {
    registry.registerPath({
      method: contract.method,
      path: contract.path,
      operationId: contract.operationId,
      responses: {
        200: {
          description:
            contract === healthContract
              ? 'Process liveness.'
              : 'Actual PostgreSQL connectivity (not migration status).',
          headers: cache,
          content: { 'application/json': { schema } },
        },
        ...(contract === readinessContract
          ? {
              503: errorResponse(
                'Database missing/unavailable: code HTTP_ERROR, message Service Unavailable.',
              ),
            }
          : {}),
        500: errorResponse(
          'Unexpected failure: code INTERNAL_ERROR. No internal exception details.',
        ),
      },
    });
  }
  for (const contract of Object.values(catalogContracts)) {
    registry.registerPath({
      method: contract.method,
      path: contract.path,
      operationId: contract.operationId,
      description:
        contract === catalogContracts.discover
          ? 'Genre/year/sort discovery, en-US, adult/video excluded. Empty optional controls mean unset. Genre membership requires the current dictionary; lookup failure is availability. Years 1800-2100; From <= To is runtime validated. popular maps to popularity.desc; newest to primary_release_date.desc including upcoming; rated to vote_average.desc with vote_count.gte=100 only. Pages 1-500; pageSize 20; totals capped to 500 pages/10000 results, not exhaustive catalogue size. Duplicate/unknown parameters rejected.'
          : contract === catalogContracts.search
            ? 'Title search, en-US, adult results excluded. Query is trimmed, 1â€“200 characters. Duplicate/unknown parameters are rejected. Pages 1-500; pageSize 20; totals capped to 500 pages/10000 results, not exhaustive catalogue size.'
            : contract === catalogContracts.trending
              ? 'Weekly by default. Only page 1 is accepted provisionally; multi-page support is UNVERIFIED. Totals are provider-reported and do not imply additional pages are requestable.'
              : contract === catalogContracts.popular
                ? 'Pages 1â€“500; totals capped to 500 pages / 10000 results.'
                : undefined,
      request: {
        query: contract.query,
        ...('params' in contract ? { params: contract.params } : {}),
      },
      responses: {
        200: {
          description:
            contract === catalogContracts.search ||
            contract === catalogContracts.discover
              ? 'Normalized FRAME catalog data. Sparse pages and valid empty pages retain the requested page and actual capped provider totals; generic provider errors remain errors. Live in-bounds out-of-range error compatibility is unverified.'
              : 'Normalized FRAME catalog data.',
          headers: cache,
          content: { 'application/json': { schema: contract.response } },
        },
        400: errorResponse('Invalid or unsupported input: VALIDATION_ERROR.'),
        ...('params' in contract
          ? { 404: errorResponse('Movie absent: MOVIE_NOT_FOUND.') }
          : {}),
        429: errorResponse('Provider rate limit: RATE_LIMITED.'),
        502: errorResponse(
          'Invalid upstream response, network or server failure: CATALOG_UNAVAILABLE.',
        ),
        503: errorResponse(
          'Provider disabled, authentication failure or deadline: CATALOG_UNAVAILABLE.',
        ),
        500: errorResponse('Unexpected internal failure: INTERNAL_ERROR.'),
      },
    });
  }
  const privateHeaders = {
    'Cache-Control': {
      description: 'Private responses must never be cached.',
      schema: { type: 'string', const: 'private, no-store' },
    },
  };
  const cookieHeader = {
    description:
      'Host-only HttpOnly SameSite=Lax cookie, Path=/; Secure in production.',
    schema: { type: 'string' },
  };
  for (const contract of Object.values(libraryContracts)) {
    registry.registerPath({
      method: contract.method,
      path: contract.path,
      operationId: contract.operationId,
      security: [{ SessionCookie: [] }],
      description:
        contract === libraryContracts.remove
          ? 'Production disabled under the same Library isolation and expected-account gates. Exact Origin, JSON and X-Frame-Client required. Atomically remove one independent collection membership for 1â€“100 selected movie IDs, or clear that entire collection across every page without filters or catalog resolution. Whole clearing has no catalog candidate limit. Removing Watched also clears viewing dates; other collection flags and dates are preserved. Returns the number of memberships actually removed. All-false records remain, matching PATCH. Concurrent single and bulk writes serialize per owner. No automatic retry.'
          : 'Production disabled pending historical ownership review. Local access requires an isolated test database or a freshly initialized and attested development schema. Ordinary browsing enriches only the page. Explicit title or genre filters and title or release sorting resolve at most 100 owned candidates globally; unavailable metadata or a larger collection returns 503 without partial totals. Confirmed removed movies are excluded by metadata filters and sorted last; dates sort descending, titles case-insensitively ascending, missing values last, ties by entry ID descending. Viewed sort is available for watched. Metadata uses at most four concurrent catalog calls and a 2.2 second budget. PATCH requires exact Origin, JSON and X-Frame-Client; memberships are independent and viewing dates cannot be future UTC dates.',
      request: {
        headers: contract.headers,
        ...('query' in contract ? { query: contract.query } : {}),
        ...('params' in contract ? { params: contract.params } : {}),
        ...('request' in contract
          ? {
              body: {
                required: true,
                content: { 'application/json': { schema: contract.request } },
              },
            }
          : {}),
      },
      responses: {
        200: {
          description: 'Private library data.',
          headers: privateHeaders,
          content: { 'application/json': { schema: contract.response } },
        },
        ...Object.fromEntries(
          [400, 401, 403, 429, 500, 503].map((status) => [
            status,
            { ...errorResponse('Sanitized error.'), headers: privateHeaders },
          ]),
        ),
      },
    });
  }
  for (const contract of Object.values(journalContracts)) {
    registry.registerPath({
      method: contract.method,
      path: contract.path,
      operationId: contract.operationId,
      security: [{ SessionCookie: [] }],
      description:
        'Private owner-scoped Journal. Access uses Library isolation and expected-account gates. New records require catalog validation; existing records can be edited and deleted during provider failure. History pages are enriched within the existing bounded catalog budget; unavailable metadata never removes personal records. Mutations require Origin, JSON and X-Frame-Client. Review text is trimmed and limited to 1â€“5,000 Unicode code points.',
      request: {
        headers: contract.headers,
        ...('query' in contract ? { query: contract.query } : {}),
        ...('params' in contract ? { params: contract.params } : {}),
        ...('request' in contract
          ? {
              body: {
                required: true,
                content: { 'application/json': { schema: contract.request } },
              },
            }
          : {}),
      },
      responses: {
        200: {
          description: 'Private journal data.',
          headers: privateHeaders,
          content: { 'application/json': { schema: contract.response } },
        },
        ...Object.fromEntries(
          [400, 401, 403, 404, 429, 500, 502, 503].map((status) => [
            status,
            { ...errorResponse('Sanitized error.'), headers: privateHeaders },
          ]),
        ),
      },
    });
  }
  for (const [name, contract] of Object.entries(authContracts)) {
    const statuses = {
      register: [400, 403, 409, 429, 503],
      login: [400, 401, 403, 429, 503],
      logout: [400, 403, 503],
      me: [401, 503],
    }[name];
    const responses = {};
    responses[contract.successStatus] = {
      description:
        name === 'logout'
          ? 'Session revoked or absent; delete the cookie.'
          : 'Login returns the canonical user and a fresh session cookie; email-first registration returns verification_pending without a session cookie. Credentials and token digests are never returned.',
      headers: {
        ...privateHeaders,
        ...(name === 'me' ? {} : { 'Set-Cookie': cookieHeader }),
      },
      ...(name === 'logout'
        ? {}
        : {
            content: {
              'application/json': {
                schema: name === 'register' ? contract.response : authUser,
              },
            },
          }),
    };
    for (const status of [...statuses, 500]) {
      const codes = {
        400: 'VALIDATION_ERROR',
        401: 'UNAUTHENTICATED',
        403: 'FORBIDDEN',
        409: name === 'register' ? 'EMAIL_ALREADY_REGISTERED' : 'CONFLICT',
        429: 'RATE_LIMITED',
        503: 'HTTP_ERROR',
        500: 'INTERNAL_ERROR',
      };
      responses[status] = {
        ...errorResponse(`Error: ${codes[status]}.`),
        headers: {
          ...privateHeaders,
          'X-Request-Id': {
            schema: { $ref: '#/components/schemas/RequestId' },
          },
        },
      };
    }
    registry.registerPath({
      method: contract.method,
      path: contract.path,
      operationId: contract.operationId,
      description:
        'Email-first registration accepts display name, email and an optional validated browsing destination. New and pending registrations return verification_pending with an opaque transaction locator and browser-binding cookie, without a session. Explicit mailbox verification authorizes browser-bound password establishment; atomic completion returns the exact user and transaction destination with a fresh session. An existing verified email returns 409 EMAIL_ALREADY_REGISTERED without sending verification mail or changing the account. This intentionally discloses verified-account existence only on registration; sign-in failures, recovery and standalone resend remain generic. Registration is unavailable when email delivery is disabled. Unsafe browser requests require exact Origin, application/json and X-Frame-Client: web. Cookie-backed authentication uses private, no-store responses. Successful login creates fresh independent sessions without revoking prior sessions. Logout revokes only the session presented in its cookie. Sessions expire after a fixed seven days.',
      ...(name === 'me' ? { security: [{ SessionCookie: [] }] } : {}),
      ...('request' in contract
        ? {
            request: {
              body: {
                required: true,
                content: { 'application/json': { schema: contract.request } },
              },
            },
          }
        : {}),
      responses,
    });
  }
  for (const [name, contract] of Object.entries(emailContracts)) {
    registry.registerPath({
      method: contract.method,
      path: contract.path,
      operationId: contract.operationId,
      description:
        'Email action links use fragments; GET never consumes a token. Delivery-disabled mode returns 503 on requests/actions. Registration verification explicitly exchanges single-use mailbox proof for an expiring HttpOnly-browser-bound continuation, without a session. Verification in another browser transfers the continuation to that browser; submitting an email alone never authorizes setup. Status and completion require both the opaque transaction reference and its browser binding. Completion atomically replaces the credential, revokes prior sessions and issues one session with the exact canonical user and validated transaction-bound destination. Resend invalidates older links and continuation grants. Legacy combined verification remains supported; recovery never issues a session. Requests acknowledge receipt without confirming eligibility or delivery. Exact Origin, JSON and X-Frame-Client required on POST. Independent process-local address/email limits apply.',
      ...(name === 'status' ? { security: [{ SessionCookie: [] }] } : {}),
      ...('request' in contract
        ? {
            request: {
              body: {
                required: true,
                content: { 'application/json': { schema: contract.request } },
              },
            },
          }
        : {}),
      responses: {
        [contract.successStatus]: {
          description:
            'Email action result; never returns raw tokens or credentials.',
          headers: {
            ...privateHeaders,
            ...([
              'verify',
              'registrationComplete',
              'registrationVerify',
              'resend',
            ].includes(name)
              ? { 'Set-Cookie': cookieHeader }
              : {}),
          },
          ...('response' in contract
            ? { content: { 'application/json': { schema: contract.response } } }
            : {}),
        },
        ...Object.fromEntries(
          [400, 401, 403, 429, 500, 503].map((code) => [
            code,
            {
              ...errorResponse(
                'Sanitized error; invalid, expired and used actions share INVALID_EMAIL_ACTION.',
              ),
              headers: privateHeaders,
            },
          ]),
        ),
      },
    });
  }
  const profile = userContracts.updateProfile;
  registry.registerPath({
    method: recommendationContract.method,
    path: recommendationContract.path,
    operationId: recommendationContract.operationId,
    security: [{ SessionCookie: [] }],
    description:
      'Private owner-scoped recommendations. Requires the session, matching X-Frame-Expected-User-Id, Library isolation and independent Journal production guards. Default limit 12, maximum 24. Optional excludeIds is a comma-separated list of at most 72 unique valid movie IDs, filtered after scoring and before deterministic 8+2+2 selection without changing eligibility or scores. Empty and partial empty results are valid and describe only the bounded acquired pool, not catalog exhaustion; total provider failure or incomplete eligibility returns unavailable. No scores or internal provenance. Initial evaluation ceilings: 40 actual provider attempts, six physical concurrent attempts, 2.7s deadline; sourcePage defaults to 1 and is bounded to 1?3 for Discover, Similar and Popular; Trending remains page one. nextSourcePage indicates the current window still has results (or needs a partial retry), a subsequent window may be explored, or null for bounded exhaustion. One window is acquired per request; exclusions never trigger extra acquisition/refill and bounded acquisition is not guaranteed throughput.',
    request: {
      headers: libraryIdentityHeadersSchema,
      query: recommendationContract.query,
    },
    responses: {
      200: {
        description:
          'Ranked eligible items with evidence-based reasons, mode, completeness and limit.',
        headers: privateHeaders,
        content: {
          'application/json': { schema: recommendationContract.response },
        },
      },
      ...Object.fromEntries(
        [400, 401, 500, 503].map((status) => [
          status,
          {
            ...errorResponse('Sanitized private error.'),
            headers: privateHeaders,
          },
        ]),
      ),
    },
  });
  for (const contract of [
    userContracts.getGenrePreferences,
    userContracts.updateGenrePreferences,
  ]) {
    registry.registerPath({
      method: contract.method,
      path: contract.path,
      operationId: contract.operationId,
      security: [{ SessionCookie: [] }],
      description:
        'Owner-scoped genre preferences. Requires matching X-Frame-Expected-User-Id and existing Library isolation and Journal production gates. PUT fully replaces zero to three unique valid movie genre IDs; nonempty updates use the Catalog dictionary. Empty clearing and GET require no provider. Responses use ascending IDs, preserving retired stored IDs until edited. PUT requires exact Origin, JSON and X-Frame-Client: web, and shares profile mutation limits (10/minute/account, 30/minute/address).',
      request: {
        headers: libraryIdentityHeadersSchema,
        query: emptyQuerySchema,
        ...(contract.method === 'put'
          ? {
              body: {
                required: true,
                content: { 'application/json': { schema: contract.request } },
              },
            }
          : {}),
      },
      responses: {
        200: {
          description: 'Confirmed preferences in canonical ascending order.',
          headers: privateHeaders,
          content: { 'application/json': { schema: contract.response } },
        },
        ...Object.fromEntries(
          [400, 401, 403, 429, 500, 502, 503].map((status) => [
            status,
            {
              ...errorResponse(
                'Sanitized error; provider failures retain CATALOG_UNAVAILABLE.',
              ),
              headers: privateHeaders,
            },
          ]),
        ),
      },
    });
  }
  const accountHeaders = z.object({
    'X-Frame-User': authContracts.me.response.shape.user.shape.id
      .optional()
      .describe(
        'Optional expected displayed user id. A supplied value must match the authenticated user or the operation returns 401 without mutation. This precondition does not authenticate the caller.',
      ),
  });
  const deletion = userContracts.deleteAccount;
  registry.registerPath({
    method: deletion.method,
    path: deletion.path,
    operationId: deletion.operationId,
    security: [{ SessionCookie: [] }],
    description:
      'Delete the authenticated account after fresh password verification or a session-bound one-time verified-email code. Requires exact Origin, JSON, X-Frame-Client and a matching X-Frame-User. The account, owned private records and sessions are removed atomically.',
    request: {
      headers: z.object({
        'X-Frame-User': authContracts.me.response.shape.user.shape.id,
      }),
      body: {
        required: true,
        content: { 'application/json': { schema: deletion.request } },
      },
    },
    responses: {
      204: {
        description: 'Account deleted and session cookie cleared.',
        headers: privateHeaders,
      },
      ...Object.fromEntries(
        [400, 401, 403, 429, 500, 503].map((status) => [
          status,
          { ...errorResponse('Sanitized error.'), headers: privateHeaders },
        ]),
      ),
    },
  });
  registry.registerPath({
    method: profile.method,
    path: profile.path,
    operationId: profile.operationId,
    security: [{ SessionCookie: [] }],
    description:
      'Update only the authenticated active user displayName. Exact Origin, application/json and X-Frame-Client: web required. Limits: 10/minute/account and 30/minute/socket address, independently enforced in this process. Trim outer whitespace; 1-100 Unicode code points. Unchanged names avoid a write; concurrent edits use ordinary last-committed-write semantics. Response is a fresh canonical identity read, private, no-store. Request-time session authorization does not serialize with logout.',
    request: {
      headers: accountHeaders,
      body: {
        required: true,
        content: { 'application/json': { schema: profile.request } },
      },
    },
    responses: {
      200: {
        description: 'Confirmed canonical current-user identity.',
        headers: privateHeaders,
        content: { 'application/json': { schema: authUser } },
      },
      ...Object.fromEntries(
        [
          [400, 'VALIDATION_ERROR'],
          [401, 'UNAUTHENTICATED'],
          [403, 'FORBIDDEN'],
          [429, 'RATE_LIMITED'],
          [503, 'HTTP_ERROR'],
          [500, 'INTERNAL_ERROR'],
        ].map(([status, code]) => [
          status,
          {
            ...errorResponse(`Error: ${code}.`),
            headers: {
              ...privateHeaders,
              'X-Request-Id': {
                schema: { $ref: '#/components/schemas/RequestId' },
              },
            },
          },
        ]),
      ),
    },
  });
  const password = userContracts.changePassword;
  registry.registerPath({
    method: password.method,
    path: password.path,
    operationId: password.operationId,
    security: [{ SessionCookie: [] }],
    description:
      'Verify current credential and hash replacement outside locks under the shared bounded password-work policy. User-first then authorizing Session lock; revalidate credential, eligibility and Session expiry using current database time after waits. Atomically update credential and revoke all user sessions. No replacement session. Exact Origin, JSON and X-Frame-Client: web required. Limits: 5/minute/account and 20/minute/socket address, process-local. Invalid current password and unchanged password are recoverable 400 errors, distinct from 401 session/credential invalidation.',
    request: {
      headers: accountHeaders,
      body: {
        required: true,
        content: { 'application/json': { schema: password.request } },
      },
    },
    responses: {
      204: {
        description:
          'Committed credential replacement and all-session revocation; clear session cookie and require re-login.',
        headers: { ...privateHeaders, 'Set-Cookie': cookieHeader },
      },
      ...Object.fromEntries(
        [
          [
            400,
            'VALIDATION_ERROR, INVALID_CURRENT_PASSWORD or PASSWORD_UNCHANGED',
          ],
          [401, 'UNAUTHENTICATED'],
          [403, 'FORBIDDEN'],
          [429, 'RATE_LIMITED'],
          [
            503,
            'HTTP_ERROR (dependency unavailability or password-work exhaustion)',
          ],
          [500, 'INTERNAL_ERROR'],
        ].map(([status, code]) => [
          status,
          {
            ...errorResponse(`Error: ${code}.`),
            headers: {
              ...privateHeaders,
              'X-Request-Id': {
                schema: { $ref: '#/components/schemas/RequestId' },
              },
            },
          },
        ]),
      ),
    },
  });
  const redirectHeaders = {
    ...privateHeaders,
    'Referrer-Policy': { schema: { type: 'string', const: 'no-referrer' } },
    Location: {
      description:
        'Google authorization URL, /, or /login or /register with an allowlisted OAuth error.',
      schema: { type: 'string' },
    },
    'Set-Cookie': {
      description:
        'On successful initiation, a short-lived HttpOnly binding cookie; on successful callback, the FRAME session cookie. Host-only, SameSite=Lax, Path=/; Secure in production.',
      schema: { type: 'string' },
    },
  };
  registry.registerPath({
    method: userContracts.deletionChallenge.method,
    path: userContracts.deletionChallenge.path,
    operationId: userContracts.deletionChallenge.operationId,
    security: [{ SessionCookie: [] }],
    description:
      'Send a short-lived deletion code to the authenticated Google-only accountâ€™s verified email. Requires matching session, exact Origin, JSON, X-Frame-Client and X-Frame-User.',
    request: {
      headers: z.object({
        'X-Frame-User': authContracts.me.response.shape.user.shape.id,
      }),
      body: {
        required: true,
        content: {
          'application/json': {
            schema: userContracts.deletionChallenge.request,
          },
        },
      },
    },
    responses: {
      204: { description: 'Challenge sent.', headers: privateHeaders },
      ...Object.fromEntries(
        [400, 401, 403, 429, 500, 503].map((status) => [
          status,
          { ...errorResponse('Sanitized error.'), headers: privateHeaders },
        ]),
      ),
    },
  });
  for (const [name, contract] of Object.entries({
    start: googleOAuthContracts.start,
    callback: googleOAuthContracts.callback,
  })) {
    registry.registerPath({
      method: contract.method,
      path: contract.path,
      operationId: contract.operationId,
      description:
        'Browser navigation only. Success returns to /; failures return to /login or /register with oauth_cancelled, oauth_expired, oauth_conflict, oauth_unavailable or oauth_failed. No arbitrary return URL is accepted.',
      request: {
        query:
          name === 'start'
            ? z.object({ source: googleOAuthSourceSchema })
            : z.object({
                state: z.string(),
                code: z.string().optional(),
                error: z.string().optional(),
                iss: z.string().optional(),
                error_description: z.string().optional(),
                error_uri: z.string().optional(),
              }),
      },
      responses: {
        303: {
          description:
            'Browser redirect. Binding and session cookies are set only on their respective successful paths.',
          headers: redirectHeaders,
        },
      },
    });
  }
  registry.registerPath({
    method: 'get',
    path: googleOAuthContracts.availability.path,
    operationId: googleOAuthContracts.availability.operationId,
    description:
      'Reports whether both credentials are configured; does not establish provider reachability or validate credentials.',
    responses: {
      200: {
        description: 'Non-secret configuration availability.',
        headers: {
          ...privateHeaders,
          'Referrer-Policy': {
            schema: { type: 'string', const: 'no-referrer' },
          },
        },
        content: {
          'application/json': {
            schema: googleOAuthContracts.availability.response,
          },
        },
      },
    },
  });
  for (const entry of [
    {
      method: 'get',
      path: '/api/v1/me/community-identity',
      operationId: 'getCommunityIdentity',
      response: communityIdentitySchema,
    },
    {
      method: 'put',
      path: '/api/v1/me/community-identity',
      operationId: 'setCommunityIdentity',
      request: communityIdentityInputSchema,
      response: communityIdentitySchema,
    },
    {
      method: 'get',
      path: '/api/v1/movies/{tmdbMovieId}/community/reviews',
      operationId: 'listCommunityReviews',
      params: movieParamsSchema,
      query: communityListQuerySchema,
      response: communityListSchema,
      anonymous: true,
    },
    {
      method: 'post',
      path: '/api/v1/movies/{tmdbMovieId}/community/reviews',
      operationId: 'createCommunityReview',
      params: movieParamsSchema,
      request: communityReviewInputSchema,
      response: communityReviewSchema,
      status: 201,
    },
    {
      method: 'patch',
      path: '/api/v1/community/reviews/{reviewId}',
      operationId: 'editCommunityReview',
      params: communityReviewParamsSchema,
      request: communityReviewInputSchema,
      response: communityReviewSchema,
    },
    {
      method: 'delete',
      path: '/api/v1/community/reviews/{reviewId}',
      operationId: 'deleteCommunityReview',
      params: communityReviewParamsSchema,
      request: z.strictObject({}),
      response: communityDeleteSchema,
    },
    {
      method: 'put',
      path: '/api/v1/community/reviews/{reviewId}/like',
      operationId: 'likeCommunityReview',
      params: communityReviewParamsSchema,
      request: z.strictObject({}),
      response: communityLikeSchema,
    },
    {
      method: 'delete',
      path: '/api/v1/community/reviews/{reviewId}/like',
      operationId: 'unlikeCommunityReview',
      params: communityReviewParamsSchema,
      request: z.strictObject({}),
      response: communityLikeSchema,
    },
    {
      method: 'get',
      path: '/api/v1/community/reviews/{reviewId}/replies',
      operationId: 'listCommunityReplies',
      params: communityReviewParamsSchema,
      query: communityReplyListQuerySchema,
      response: communityReplyListSchema,
      anonymous: true,
    },
    {
      method: 'post',
      path: '/api/v1/community/reviews/{reviewId}/replies',
      operationId: 'createCommunityReply',
      params: communityReviewParamsSchema,
      request: communityReplyInputSchema,
      response: communityReplyMutationSchema,
      status: 201,
    },
    {
      method: 'patch',
      path: '/api/v1/community/replies/{replyId}',
      operationId: 'editCommunityReply',
      params: communityReplyParamsSchema,
      request: communityReplyInputSchema,
      response: communityReplyMutationSchema,
    },
    {
      method: 'delete',
      path: '/api/v1/community/replies/{replyId}',
      operationId: 'deleteCommunityReply',
      params: communityReplyParamsSchema,
      request: z.strictObject({}),
      response: communityReplyMutationSchema,
    },
    {
      method: 'post',
      path: '/api/v1/community/reports/{kind}/{targetId}',
      operationId: 'reportCommunityContent',
      params: communityTargetParamsSchema,
      request: communityReportInputSchema,
      response: communityReportResultSchema,
      status: 201,
    },
    {
      method: 'get',
      path: '/api/v1/community/moderation/access',
      operationId: 'communityModerationAccess',
      query: emptyQuerySchema,
      response: communityModerationAccessSchema,
    },
    {
      method: 'get',
      path: '/api/v1/community/moderation/reports',
      operationId: 'communityPendingReports',
      query: communityReplyListQuerySchema,
      response: communityModerationReportsSchema,
    },
    {
      method: 'get',
      path: '/api/v1/community/moderation/hidden',
      operationId: 'communityHiddenContent',
      query: communityModerationHiddenQuerySchema,
      response: communityModerationHiddenSchema,
    },
    {
      method: 'get',
      path: '/api/v1/community/moderation/history',
      operationId: 'communityModerationHistory',
      query: communityReplyListQuerySchema,
      response: communityModerationHistorySchema,
    },
    {
      method: 'patch',
      path: '/api/v1/community/moderation/targets/{kind}/{targetId}',
      operationId: 'moderateCommunityContent',
      params: communityTargetParamsSchema,
      request: communityModerationInputSchema,
      response: communityModerationResultSchema,
    },
    {
      method: 'post',
      path: '/api/v1/community/moderation/reports/{reportId}/dismiss',
      operationId: 'dismissCommunityReport',
      params: communityReportParamsSchema,
      request: z.strictObject({}),
      response: communityModerationResultSchema,
    },
  ]) {
    registry.registerPath({
      method: entry.method,
      path: entry.path,
      operationId: entry.operationId,
      description:
        'Community is unavailable in production. Viewer-specific reads require a matching X-Frame-Expected-User-Id and session; unscoped public reads remain anonymous. Mutations require exact Origin, JSON and X-Frame-Client. Reports require verified email, reject self/duplicate targets and never automatically hide content. Every moderation endpoint requires a verified session and the server-only administrator User ID allowlist, denied by default. Report limits are 5/account and 20/address per minute; moderation writes 30/account and 90/address. Top uses likes/creation/ID descending; Latest creation/ID descending. Replies are single-level chronological offset pages. Hidden parents suppress threads and averages; hidden replies do not count publicly. Deleted parents cannot be restored. Audit history contains no content copies or reporter details.',
      security: entry.anonymous
        ? [{}, { SessionCookie: [] }]
        : [{ SessionCookie: [] }],
      request: {
        headers: entry.anonymous
          ? libraryIdentityHeadersSchema.partial()
          : libraryIdentityHeadersSchema,
        ...(entry.params ? { params: entry.params } : {}),
        ...(entry.query ? { query: entry.query } : {}),
        ...(entry.request
          ? {
              body: {
                required: true,
                content: { 'application/json': { schema: entry.request } },
              },
            }
          : {}),
      },
      responses: {
        [entry.status || 200]: {
          description: 'Community response.',
          headers: privateHeaders,
          content: { 'application/json': { schema: entry.response } },
        },
        ...Object.fromEntries(
          [400, 401, 403, 404, 409, 429, 500, 502, 503].map((status) => [
            status,
            errorResponse('Request rejected or unavailable.'),
          ]),
        ),
      },
    });
  }
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: { title: 'FRAME API', version: '1.0.0' },
  });
}

async function checkOpenApi() {
  const document = generateOpenApi();
  // Validate structure/references without permitting network reference resolution.
  await SwaggerParser.validate(structuredClone(document), {
    resolve: { external: false },
  });
  if (JSON.stringify(document) !== JSON.stringify(generateOpenApi()))
    throw new Error('Nondeterministic OpenAPI generation');
  return document;
}

if (require.main === module) {
  checkOpenApi()
    .then((document) => {
      if (!process.argv.includes('--check')) {
        const { mkdirSync, writeFileSync } = require('node:fs');
        const { resolve } = require('node:path');
        const directory = resolve(__dirname, '../../../tmp/openapi');
        mkdirSync(directory, { recursive: true });
        writeFileSync(
          resolve(directory, 'frame-api.json'),
          JSON.stringify(document, null, 2) + '\n',
        );
      }
      console.log('OpenAPI 3.1 generation, validation and determinism passed.');
    })
    .catch(() => {
      console.error('OpenAPI validation failed.');
      process.exitCode = 1;
    });
}

module.exports = { generateOpenApi, checkOpenApi };
