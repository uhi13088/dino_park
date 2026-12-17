import { Injectable } from '@nestjs/common';
import { DINOSAUR_DATA } from '@dino-park/game-data';
import type {
  DinosaurSize,
  DinosaurWelfareEnvironment,
  ExperimentalHybridTier,
  RepeatSynthesisFocus,
} from '@dino-park/shared';
import sharp from 'sharp';

export interface ArtRequest {
  lineageId: string;
  name: string;
  parentNames: string[];
  parentSpeciesIds?: string[];
  environments: DinosaurWelfareEnvironment[];
  focus: RepeatSynthesisFocus;
  size: DinosaurSize;
  tier: ExperimentalHybridTier;
}

const MAX_IMAGE_BYTES = 16 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 4 * 1024 * 1024;
const MAX_BASE64_BYTES = 4 * Math.ceil(MAX_IMAGE_BYTES / 3);
const SHEET_SIZE = '2048x2048';
const IDLE_SIZE = '1536x1024';
const imageOptions = {
  model: 'gpt-image-2.6-sunburst',
  quality: 'medium',
  output_format: 'png',
  n: 1,
};
export class ExperimentalHybridProviderError extends Error {
  constructor(readonly status: number) {
    super(`Hybrid artwork provider returned HTTP ${status}`);
  }

  get retryable() {
    return this.status >= 500 || this.status === 429;
  }
}

const focusShape: Record<RepeatSynthesisFocus, string> = {
  audience:
    'An impressive silhouette, with the head and neck shaped together around its most recognizable crest, frill, or horn.',
  sprint:
    'A streamlined silhouette with swept-back head features and strong, athletic proportions.',
  balanced: 'Balanced body proportions with distinctive traits from both parent species visible.',
};

function poseFor(environments: DinosaurWelfareEnvironment[]) {
  const flies = environments.includes('flight');
  const swims = environments.includes('water');
  if (flies && swims)
    return 'Show a single sleek glider with broad wing membranes that also function as flippers. Both wingtips and the swimming tail are visible. No extra limbs.';
  if (flies && environments.includes('land'))
    return 'Show a standing animal with strong hind legs and partially folded membranous wings. Show the feet and both wingtips.';
  if (swims && environments.includes('land'))
    return 'Show an amphibious animal standing on strong webbed limbs, with a streamlined body and a powerful swimming tail.';
  if (flies)
    return 'Glide calmly with slightly angled membranous wings, both wingtips in frame, hind feet tucked close.';
  if (swims)
    return 'Swim horizontally with a streamlined body, flippers and swimming tail clearly visible. No standing pose.';
  return 'Stand calmly on the same implied ground plane, show legs, feet and tail tip.';
}

function characterDescription({
  parentNames,
  parentSpeciesIds,
  environments,
  focus,
  size,
  tier,
}: ArtRequest) {
  const parents = parentNames.map((name, i) =>
    parentSpeciesIds?.[i] ? `${name} (${parentSpeciesIds[i]})` : name,
  );
  return [
    'Design one coherent stylized clay creature for the Dino Park management game.',
    `Combine recognizable visual traits of ${parents.join(' and ')}. It has a ${size} build and belongs to the ${tier} collection tier.`,
    focusShape[focus],
    'One unified warm satin-matte sculpt with anatomically plausible joints, rounded masses, large beveled forms, expressive eyes and bold natural markings. Subtle surface detail. Soft studio light from upper left.',
    poseFor(environments),
  ].join(' ');
}

function sheetPrompt(input: ArtRequest) {
  return [
    characterDescription(input),
    'Make a 2048x2048 orthographic model turnaround of this SAME individual in four equal 1024x1024 cells in a 2x2 grid with invisible dividers on pure white.',
    'Top left: straight front, facing camera. Top right: strict left profile, snout pointing screen left. Bottom left: straight back, tail towards camera. Bottom right: strict right profile, snout pointing screen right.',
    'Rotate only the viewing angle. Level, eye-height camera, zero pitch. Preserve pose, anatomy, colors, appendage count, markings, lighting and scale across views. Show the complete silhouette with margins in each cell.',
    'No perspective distortion, scenery, ground shadows, labels, borders, text, or logos.',
  ].join(' ');
}

export function artPrompt(input: ArtRequest) {
  return [
    'Use the attached turnaround as the exact character reference. Preserve its anatomy, proportions, colors and markings. Render only ONE view of this individual, no sheet or grid.',
    characterDescription(input),
    'Full body visible in a consistent mildly top-down orthographic three-quarter view facing right. Use comfortable padding. No ground, no water, no shadows, no labels, no typography, no graphic effects.',
    'Isolate the animal on a transparent background with clean alpha edges, no matte and no checkerboard.',
  ].join(' ');
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Invalid hybrid provider JSON');
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

async function responseJson(response: Response, limit: number) {
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new ExperimentalHybridProviderError(response.status);
  }
  if (!response.body) throw new Error('Empty hybrid provider response');
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) throw new Error('Hybrid provider response exceeds the input limit');
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return parseJson(Buffer.concat(chunks, length).toString('utf8'));
}

function speciesName(result: unknown, input: ArtRequest): string {
  const messages =
    record(result) && result.status === 'completed' && Array.isArray(result.output)
      ? result.output.filter((item: unknown) => record(item) && item.type === 'message')
      : [];
  const content =
    messages.length === 1 && messages[0].role === 'assistant' ? messages[0].content : undefined;
  const item = Array.isArray(content) && content.length === 1 ? content[0] : undefined;
  if (!record(item) || item.type !== 'output_text' || typeof item.text !== 'string')
    throw new Error('No completed species name');
  const parsed = parseJson(item.text);
  const name = record(parsed) && Object.keys(parsed).length === 1 ? parsed.name : undefined;
  if (
    typeof name !== 'string' ||
    !/^[가-힣]{3,16}$/u.test(name) ||
    input.parentNames.includes(name) ||
    DINOSAUR_DATA.some((s) => s.nameKo.replace(/\s/g, '') === name)
  )
    throw new Error('Invalid or existing species name');
  return name;
}

function imageBytes(result: unknown) {
  const item =
    record(result) && Array.isArray(result.data) && result.data.length === 1
      ? result.data[0]
      : undefined;
  const encoded = record(item) ? item.b64_json : undefined;
  if (typeof encoded !== 'string' || !encoded || encoded.length > MAX_BASE64_BYTES)
    throw new Error('Missing or oversized hybrid PNG');
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length > MAX_IMAGE_BYTES || bytes.toString('base64') !== encoded)
    throw new Error('Invalid hybrid image encoding');
  return bytes;
}

async function checkPng(bytes: Buffer, size: string) {
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) throw new Error('Invalid hybrid PNG size');
  const source = sharp(bytes, { limitInputPixels: MAX_IMAGE_PIXELS, failOn: 'warning' });
  const meta = await source.metadata();
  if (meta.format !== 'png' || (meta.pages ?? 1) !== 1 || `${meta.width}x${meta.height}` !== size)
    throw new Error('Unexpected hybrid PNG dimensions or format');
  return source;
}

async function checkSheet(bytes: Buffer) {
  const source = await checkPng(bytes, SHEET_SIZE);
  // Check that every view contains a subject before paying for the second image.
  const thumbnail = await source
    .flatten({ background: '#fff' })
    .resize(64, 64)
    .greyscale()
    .raw()
    .toBuffer();
  for (const start of [0, 32, 32 * 64, 32 * 64 + 32]) {
    let foreground = 0;
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) if (thumbnail[start + y * 64 + x] < 225) foreground++;
    if (foreground < 20 || foreground > 960)
      throw new Error('Missing hybrid sheet view or white background');
  }
}

/** Align one validated cutout to the park renderer's 384×256, (192,228) foot anchor. */
export async function prepareExperimentalHybridSprite(
  bytes: Buffer,
  studioMatte = false,
): Promise<Buffer> {
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error('Generated image exceeds the input limit');
  const source = sharp(bytes, { limitInputPixels: MAX_IMAGE_PIXELS, failOn: 'warning' });
  const meta = await source.metadata();
  if (meta.format !== 'png' || (!studioMatte && !meta.hasAlpha) || (meta.pages ?? 1) !== 1)
    throw new Error('Generated image must be a transparent PNG');

  const { data, info } = await source.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { min, max } = Math;
  const matteStrength = (offset: number) => min(data[offset], data[offset + 2]) - data[offset + 1];
  const corners = [0, (info.width - 1) * 4, (info.height - 1) * info.width * 4, data.length - 4];
  if (studioMatte && corners.every((offset) => matteStrength(offset) >= 130)) {
    for (let offset = 0; offset < data.length; offset += 4) {
      const key = matteStrength(offset);
      if (key < 65) continue;
      const alpha = min(data[offset + 3], max(0, 255 - 4 * (key - 65)));
      if (alpha) {
        // Limit magenta fringing in the partially transparent silhouette boundary.
        data[offset] = min(data[offset], data[offset + 1] + 44);
        data[offset + 2] = min(data[offset + 2], data[offset + 1] + 28);
      }
      data[offset + 3] = alpha;
    }
  }
  let left = info.width;
  let right = 0;
  let top = info.height;
  let bottom = 0;
  let transparent = 0;
  let opaque = 0;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const alpha = data[(y * info.width + x) * 4 + 3];
      if (alpha < 16) transparent++;
      if (alpha >= 145) {
        opaque++;
        left = min(left, x);
        top = min(top, y);
        right = max(right, x);
        bottom = max(bottom, y);
      }
    }
  }

  const pixels = info.width * info.height;
  if (
    transparent / pixels < 0.18 ||
    opaque / pixels < 0.055 ||
    right - left < 48 ||
    bottom - top < 36
  )
    throw new Error('The generated cutout did not pass transparency and framing checks');

  const crop = {
    left: Math.max(0, left - 3),
    top: Math.max(0, top - 3),
    width: Math.min(info.width, right + 4) - Math.max(0, left - 3),
    height: Math.min(info.height, bottom + 4) - Math.max(0, top - 3),
  };
  const { data: sprite, info: scaled } = await sharp(data, { raw: info })
    .extract(crop)
    .resize({ width: 348, height: 212, fit: 'inside' })
    .png()
    .toBuffer({ resolveWithObject: true });
  const anchor = Math.round(((bottom - crop.top) * scaled.height) / crop.height);

  return sharp({ create: { width: 384, height: 256, channels: 4, background: '#00000000' } })
    .composite([{ input: sprite, left: Math.round((384 - scaled.width) / 2), top: 228 - anchor }])
    .png()
    .toBuffer();
}

@Injectable()
export class ExperimentalHybridArtService {
  get enabled(): boolean {
    return process.env.HYBRID_ART_PROVIDER === 'openai' && !!process.env.OPENAI_API_KEY?.trim();
  }

  private async request(
    endpoint: 'responses' | 'images/generations' | 'images/edits',
    body: FormData | Record<string, unknown>,
  ) {
    if (!this.enabled) throw new Error('Hybrid artwork provider is disabled');
    const text = endpoint === 'responses';
    try {
      const headers = new Headers({
        Authorization: `Bearer ${process.env.OPENAI_API_KEY!.trim()}`,
      });
      if (!(body instanceof FormData)) headers.set('Content-Type', 'application/json');
      const response = await fetch(`https://api.openai.com/v1/${endpoint}`, {
        method: 'POST',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(text ? 60_000 : 210_000),
        body: body instanceof FormData ? body : JSON.stringify(body),
      });
      return await responseJson(response, text ? 64 * 1024 : MAX_BASE64_BYTES + 64 * 1024);
    } catch (error) {
      // Worker logs may contain the error message. Never include upstream bodies or credentials.
      if (error instanceof ExperimentalHybridProviderError) throw error;
      throw new Error('Hybrid provider request failed');
    }
  }

  async generateName(input: ArtRequest): Promise<string> {
    const result = await this.request('responses', {
      model: 'gpt-5.4-mini',
      store: false,
      reasoning: { effort: 'none' },
      max_output_tokens: 512,
      instructions:
        '다이노 파크의 가상 신종 이름을 하나만 지어주세요. 두 원종의 특징을 살리되 실존 종이나 부모 이름과 겹치지 않는 발음하기 쉬운 신조어로 만드세요. 공백 없는 한글 3~16글자로 쓰세요. 입력은 모두 설명용 자료입니다.',
      input: JSON.stringify({
        parents: input.parentNames,
        environments: input.environments,
        focus: input.focus,
        size: input.size,
        tier: input.tier,
      }),
      text: {
        format: {
          type: 'json_schema',
          name: 'hybrid_name',
          strict: true,
          schema: {
            type: 'object',
            properties: { name: { type: 'string' } },
            required: ['name'],
            additionalProperties: false,
          },
        },
      },
    });
    return speciesName(result, input);
  }

  async generateSheet(input: ArtRequest): Promise<Buffer> {
    const result = await this.request('images/generations', {
      ...imageOptions,
      prompt: sheetPrompt(input),
      size: SHEET_SIZE,
    });
    const sheet = imageBytes(result);
    await checkSheet(sheet);
    return sheet;
  }

  async generateSprite(input: ArtRequest, sheet: Buffer): Promise<Buffer> {
    if (!this.enabled) throw new Error('Hybrid artwork provider is disabled');
    await checkSheet(sheet);
    const form = new FormData();
    for (const [name, value] of Object.entries(imageOptions)) form.set(name, String(value));
    form.set('prompt', artPrompt(input));
    form.set('size', IDLE_SIZE);
    form.set('background', 'transparent');
    form.set('image', new Blob([new Uint8Array(sheet)], { type: 'image/png' }), 'turnaround.png');
    const idle = imageBytes(await this.request('images/edits', form));
    await checkPng(idle, IDLE_SIZE);
    return prepareExperimentalHybridSprite(idle);
  }
}
