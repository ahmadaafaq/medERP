import { NextRequest, NextResponse } from 'next/server';
import * as crypto from 'crypto';

const ALLOWED_PDF_HOSTS = (process.env.PDF_PROXY_ALLOWED_HOSTS || 'myportal.srms.ac.in')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

interface VerifiedJwtResult {
  valid: boolean;
  status?: number;
  error?: string;
}

function verifyHs256Jwt(token: string): VerifiedJwtResult {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    return { valid: false, status: 500, error: 'JWT verification secret not configured' };
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return { valid: false, status: 401, error: 'Malformed JWT' };
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; typ?: string };
  let payload: { sub?: string; exp?: number; nbf?: number; iss?: string; aud?: string };

  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return { valid: false, status: 401, error: 'Invalid JWT encoding' };
  }

  if (header?.alg !== 'HS256') {
    return { valid: false, status: 401, error: 'Unsupported JWT algorithm' };
  }

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${headerB64}.${payloadB64}`)
    .digest();

  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return { valid: false, status: 401, error: 'Invalid signature encoding' };
  }

  if (
    actualSig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(actualSig, expectedSig)
  ) {
    return { valid: false, status: 401, error: 'Invalid JWT signature' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return { valid: false, status: 401, error: 'JWT expired' };
  }
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec) {
    return { valid: false, status: 401, error: 'JWT not yet valid' };
  }
  if (payload.iss && payload.iss !== 'unicampus-erp') {
    return { valid: false, status: 401, error: 'Invalid JWT issuer' };
  }
  if (payload.aud && payload.aud !== 'unicampus-client') {
    return { valid: false, status: 401, error: 'Invalid JWT audience' };
  }
  if (!payload.sub) {
    return { valid: false, status: 401, error: 'Missing JWT subject' };
  }

  return { valid: true };
}

export async function GET(req: NextRequest) {
  const authCookie = req.cookies.get('auth_token')?.value;
  const authHeader = req.headers.get('authorization');
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';
  const token = bearerToken || authCookie || '';

  if (!token) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const jwtCheck = verifyHs256Jwt(token);
  if (!jwtCheck.valid) {
    return NextResponse.json(
      { error: jwtCheck.error || 'Unauthorized' },
      { status: jwtCheck.status || 401 },
    );
  }

  const { searchParams } = new URL(req.url);
  const rawUrl = searchParams.get('url');
  if (!rawUrl) {
    return NextResponse.json({ error: 'Missing url' }, { status: 400 });
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return NextResponse.json({ error: 'Invalid URL' }, { status: 400 });
  }

  if (parsed.protocol !== 'https:' || !ALLOWED_PDF_HOSTS.includes(parsed.hostname.toLowerCase())) {
    return NextResponse.json({ error: 'Forbidden target host' }, { status: 403 });
  }

  try {
    const response = await fetch(parsed.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });

    if (!response.ok) {
      return new NextResponse(`Failed to fetch PDF: ${response.status}`, { status: response.status });
    }

    const headers = new Headers();
    headers.set('Content-Type', response.headers.get('Content-Type') || 'application/pdf');
    headers.set('Content-Disposition', 'inline');
    if (response.headers.get('Content-Length')) {
      headers.set('Content-Length', response.headers.get('Content-Length')!);
    }

    return new NextResponse(response.body, {
      status: 200,
      headers,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
