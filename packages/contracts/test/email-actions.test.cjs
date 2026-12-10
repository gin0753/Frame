const {generateOpenApi}=require('../scripts/openapi.cjs');
const {test}=require('node:test');const assert=require('node:assert/strict');
const {emailActionRequestSchema,emailAddressRequestSchema,registrationResponseSchema,emailContracts}=require('@frame/contracts');

test('email action contracts keep normalization, strict bodies and existing password bounds',()=>{
  assert.equal(emailAddressRequestSchema.parse({email:' READER@example.test '}).email,'reader@example.test');
  for(const token of ['', 'a'.repeat(42), 'a'.repeat(44), '<script>'])assert.equal(emailActionRequestSchema.safeParse({token,password:'synthetic password'}).success,false);
  assert.ok(emailActionRequestSchema.safeParse({token:'a'.repeat(43),password:'synthetic password'}).success);assert.equal(emailActionRequestSchema.safeParse({token:'a'.repeat(43),password:'short'}).success,false);assert.equal(emailActionRequestSchema.safeParse({token:'a'.repeat(43),password:'synthetic password',userId:'forbidden'}).success,false);assert.deepEqual(registrationResponseSchema.parse({status:'verification_pending'}),{status:'verification_pending'});
});
test('OpenAPI contains every email endpoint, optional registration outcome and no GET mutation',()=>{
  const doc=generateOpenApi();for(const contract of Object.values(emailContracts)){const route=doc.paths[contract.path][contract.method];assert.ok(route.responses[contract.successStatus]);assert.equal(route.operationId,contract.operationId);}
  for(const path of ['/api/v1/auth/email/verify','/api/v1/auth/password/reset'])assert.equal(doc.paths[path].get,undefined);
  assert.ok(doc.paths['/api/v1/auth/register'].post.responses[201].content['application/json'].schema.anyOf);
});
