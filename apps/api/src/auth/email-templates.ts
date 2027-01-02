import { EMAIL_ACTION_LIFETIME_MS, type EmailPurpose } from './email-policy';

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    return {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[character]!;
  });
}

const content = {
  verify: {
    subject: 'Verify your email — FRAME',
    eyebrow: 'EMAIL VERIFICATION',
    heading: 'Verify your email.',
    description: 'Confirm your email to finish creating your FRAME account.',
    action: 'Verify email',
    instructions:
      'Select Verify email on the confirmation page. Set your password in your original registration tab, or choose Continue here instead on the verification page.',
    security:
      'If you didn’t request a FRAME account, you can ignore this email.',
  },
  reset: {
    subject: 'Reset your password — FRAME',
    eyebrow: 'PASSWORD RECOVERY',
    heading: 'Reset your password.',
    description: 'Choose a new password to return to your FRAME account.',
    action: 'Reset password',
    instructions:
      'Open the link and save your new password. This signs you out on every device. Then sign in with your new password.',
    security:
      'If you didn’t request a password reset, ignore this email. Your password stays unchanged until you save a new one.',
  },
  delete: {
    subject: 'Confirm account deletion — FRAME',
    eyebrow: 'ACCOUNT SECURITY',
    heading: 'Confirm account deletion.',
    description: 'Use this code to confirm your account deletion request.',
    action: '',
    instructions:
      'Return to your open FRAME account settings, enter the code and explicitly confirm deletion. Entering the code alone does not delete your account.',
    security:
      'If you didn’t request account deletion, ignore this email and don’t share the code. Your account remains active unless you explicitly confirm deletion.',
  },
} as const;

export function createEmailTemplate(
  origin: string,
  purpose: EmailPurpose,
  token: string,
) {
  const copy = content[purpose];
  const lifetime = EMAIL_ACTION_LIFETIME_MS[purpose];
  const expiry =
    lifetime % (60 * 60 * 1000) === 0
      ? `${lifetime / (60 * 60 * 1000)} hours`
      : `${lifetime / (60 * 1000)} minutes`;
  const expiryNotice = `This ${purpose === 'delete' ? 'code' : 'link'} expires in ${expiry}.`;
  // AuthConfig supplies the validated canonical origin. Only the fragment
  // contains mailbox proof; encoding and HTML escaping protect its two contexts.
  const link =
    purpose === 'delete'
      ? null
      : `${origin}/${purpose === 'verify' ? 'verify-email' : 'reset-password'}#token=${encodeURIComponent(token)}`;
  const action = link
    ? `
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td bgcolor="#d7af89" style="border-radius:6px;text-align:center;mso-padding-alt:15px 24px;">
                          <a href="${escapeHtml(link)}" style="display:inline-block;padding:15px 24px;border:1px solid #d7af89;border-radius:6px;color:#101113;font-size:15px;line-height:20px;font-weight:700;text-decoration:none;">${copy.action}</a>
                        </td>
                      </tr>
                    </table>`
    : `
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td bgcolor="#151619" style="padding:20px 12px;border:1px solid #69503c;border-radius:6px;text-align:center;">
                          <p style="margin:0 0 12px;color:#c8c5c2;font-size:12px;line-height:18px;">Verification code</p>
                          <p style="margin:0;color:#d7af89;font-family:'Courier New',Courier,monospace;font-size:24px;line-height:32px;font-weight:700;letter-spacing:1.5px;white-space:nowrap;">${escapeHtml(token)}</p>
                        </td>
                      </tr>
                    </table>`;

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="referrer" content="no-referrer">
    <meta name="color-scheme" content="dark">
    <title>${copy.subject}</title>
  </head>
  <body bgcolor="#101113" style="margin:0;padding:0;background-color:#101113;color:#f4f2ee;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#101113" style="font-family:Arial,Helvetica,sans-serif;">
      <tr>
        <td align="center" style="padding:32px 12px;">
          <!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#1c1e22" style="max-width:560px;border:1px solid #35302b;border-radius:8px;">
            <tr>
              <td style="padding:32px 24px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="padding-bottom:40px;color:#f4f2ee;font-size:20px;line-height:24px;font-weight:700;letter-spacing:3px;">FRAME<span style="color:#d7af89;">.</span></td>
                  </tr>
                  <tr>
                    <td style="padding-bottom:16px;color:#d7af89;font-size:11px;line-height:16px;font-weight:700;letter-spacing:2px;">${copy.eyebrow}</td>
                  </tr>
                  <tr>
                    <td style="padding-bottom:20px;">
                      <h1 style="margin:0;color:#f4f2ee;font-family:Georgia,'Times New Roman',serif;font-size:32px;line-height:40px;font-weight:400;">${copy.heading}</h1>
                    </td>
                  </tr>
                  <tr>
                    <td style="color:#c8c5c2;font-size:16px;line-height:26px;">
                      <p style="margin:0;">${copy.description}</p>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding-top:32px;padding-bottom:28px;">${action}
                    </td>
                  </tr>
                  <tr>
                    <td style="color:#c8c5c2;font-size:14px;line-height:23px;">
                      <p style="margin:0;">${copy.instructions}</p>
                      <p style="margin:16px 0 0;color:#d7af89;">${expiryNotice}</p>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding-top:32px;">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td style="border-top:1px solid #35302b;padding-top:24px;color:#a7a8ac;font-size:12px;line-height:20px;">
                            <p style="margin:0;">${copy.security}</p>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
          <!--[if mso]></td></tr></table><![endif]-->
        </td>
      </tr>
    </table>
  </body>
</html>`;
  const text = [
    'FRAME',
    copy.eyebrow,
    copy.heading,
    copy.description,
    link ? `${copy.action}:\n${link}` : `Verification code: ${token}`,
    copy.instructions,
    expiryNotice,
    copy.security,
  ].join('\n\n');

  return { subject: copy.subject, html, text };
}
