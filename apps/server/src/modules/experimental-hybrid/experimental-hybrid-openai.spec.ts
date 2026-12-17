import { DinosaurSize, Rarity } from '@dino-park/shared';
import sharp from 'sharp';
import {
  ExperimentalHybridArtService,
  ExperimentalHybridProviderError,
  type ArtRequest,
} from './experimental-hybrid-art.service';

const input: ArtRequest = {
  lineageId: 'private-lineage-id',
  name: '파도날개',
  parentNames: ['프테라노돈', '이크티오사우루스'],
  parentSpeciesIds: ['pteranodon', 'ichthyosaurus'],
  environments: ['flight', 'water'],
  focus: 'balanced',
  size: DinosaurSize.MEDIUM,
  tier: Rarity.EPIC,
};

const response = (name: unknown) =>
  Response.json({
    status: 'completed',
    output: [
      { type: 'reasoning', summary: [] },
      {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: JSON.stringify({ name }) }],
      },
    ],
  });
const imageResponse = (bytes: Buffer) =>
  Response.json({ data: [{ b64_json: bytes.toString('base64') }] });

async function sheetFixture(views = 4) {
  const subject = await sharp({
    create: { width: 400, height: 300, channels: 3, background: '#995533' },
  })
    .png()
    .toBuffer();
  return sharp({
    create: { width: 2048, height: 2048, channels: 3, background: 'white' },
  })
    .composite(
      Array.from({ length: views }, (_, i) => ({
        input: subject,
        left: 300 + (i % 2) * 1024,
        top: 300 + Math.floor(i / 2) * 1024,
      })),
    )
    .png()
    .toBuffer();
}

describe('OpenAI hybrid artwork adapter', () => {
  const artist = new ExperimentalHybridArtService();
  const fetchMock = jest.fn();
  beforeEach(() => {
    jest.replaceProperty(process, 'env', {
      ...process.env,
      HYBRID_ART_PROVIDER: 'openai',
      OPENAI_API_KEY: 'test-secret',
    });
    fetchMock.mockReset().mockRejectedValue(new Error('Unexpected request'));
    jest.spyOn(globalThis, 'fetch').mockImplementation(fetchMock);
  });
  afterEach(() => jest.restoreAllMocks());

  it('stays disabled unless both provider and key are explicit', async () => {
    process.env.HYBRID_ART_PROVIDER = 'fal';
    expect(artist.enabled).toBe(false);
    await expect(artist.generateName(input)).rejects.toThrow('disabled');
    process.env.HYBRID_ART_PROVIDER = 'openai';
    process.env.OPENAI_API_KEY = ' ';
    await expect(artist.generateSheet(input)).rejects.toThrow('disabled');
    await expect(artist.generateSprite(input, Buffer.alloc(0))).rejects.toThrow('disabled');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('requests a strict Korean name without storing the response or sending internal identifiers', async () => {
    fetchMock.mockResolvedValueOnce(response('파도날개'));
    await expect(artist.generateName(input)).resolves.toBe('파도날개');
    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(request.headers.get('authorization')).toBe('Bearer test-secret');
    expect(request.redirect).toBe('error');
    expect(request.body).not.toContain(input.lineageId);
    expect(JSON.parse(request.body)).toMatchObject({
      model: 'gpt-5.4-mini',
      store: false,
      text: {
        format: {
          type: 'json_schema',
          strict: true,
          schema: { required: ['name'], additionalProperties: false },
        },
      },
    });
  });

  it.each(['프테라노돈', '스테고사우루스', '점', '이름-a', '<script>', 12])(
    'rejects invalid and existing names (%s)',
    async (name) => {
      fetchMock.mockResolvedValueOnce(response(name));
      await expect(artist.generateName(input)).rejects.toThrow('Invalid or existing');
    },
  );

  it('rejects incomplete responses and limits streamed JSON', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ status: 'incomplete', output: [] }));
    await expect(artist.generateName(input)).rejects.toThrow('No completed');
    fetchMock.mockResolvedValueOnce(new Response('x'.repeat(65537)));
    await expect(artist.generateName(input)).rejects.toThrow('provider request failed');
  });

  it('generates a clay turnaround then uploads that exact PNG to edit one anchored map sprite', async () => {
    const sheet = await sheetFixture();
    const subject = await sharp({
      create: { width: 930, height: 500, channels: 3, background: '#805622' },
    })
      .png()
      .toBuffer();
    const idle = await sharp({
      create: { width: 1536, height: 1024, channels: 4, background: '#00000000' },
    })
      .composite([{ input: subject }])
      .png()
      .toBuffer();
    fetchMock
      .mockResolvedValueOnce(imageResponse(sheet))
      .mockResolvedValueOnce(imageResponse(idle));
    const source = await artist.generateSheet(input);
    expect(source.equals(sheet)).toBe(true);
    const sprite = await artist.generateSprite(input, source);
    const { data, info } = await sharp(sprite).raw().toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 384, height: 256, channels: 4 });
    expect(data[3]).toBe(0);
    expect(data[(227 * 384 + 192) * 4 + 3]).toBeGreaterThan(128);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'https://api.openai.com/v1/images/generations',
      'https://api.openai.com/v1/images/edits',
    ]);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({
      model: 'gpt-image-2.6-sunburst',
      size: '2048x2048',
      output_format: 'png',
      n: 1,
    });
    expect(body.prompt).toMatch(/front.*left profile.*back.*right profile/);
    expect(body.prompt).toContain('clay');
    const edit = fetchMock.mock.calls[1][1];
    expect(edit.headers.has('content-type')).toBe(false);
    const form = edit.body as FormData;
    expect(form.get('model')).toBe('gpt-image-2.6-sunburst');
    expect(form.get('size')).toBe('1536x1024');
    expect(form.get('background')).toBe('transparent');
    expect(form.get('prompt')).toContain('also function as flippers');
    expect(Buffer.from(await (form.get('image') as Blob).arrayBuffer()).equals(sheet)).toBe(true);
  });

  it('checks source images before editing and never follows returned media URLs', async () => {
    const incomplete = await sheetFixture(3);
    await expect(artist.generateSprite(input, incomplete)).rejects.toThrow(
      'Missing hybrid sheet view',
    );
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(
      Response.json({ data: [{ url: 'https://example.invalid/asset' }] }),
    );
    await expect(artist.generateSheet(input)).rejects.toThrow('Missing or oversized');
    fetchMock.mockResolvedValueOnce(
      Response.json({ data: [{ b64_json: 'data:image/png;base64,YWJj' }] }),
    );
    await expect(artist.generateSheet(input)).rejects.toThrow('Invalid hybrid image encoding');
    const thumbnail = await sharp(incomplete).resize(256, 256).png().toBuffer();
    fetchMock.mockResolvedValueOnce(imageResponse(thumbnail));
    await expect(artist.generateSheet(input)).rejects.toThrow('dimensions');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('retains retryable statuses without leaking error bodies or request details', async () => {
    for (const status of [401, 429, 503]) {
      fetchMock.mockResolvedValueOnce(new Response('test-secret', { status }));
      const error = await artist.generateName(input).catch((reason) => reason);
      expect(error).toBeInstanceOf(ExperimentalHybridProviderError);
      expect(error.retryable).toBe(status !== 401);
      expect(error.message).not.toContain('test-secret');
    }
    fetchMock.mockRejectedValueOnce(new Error('test-secret'));
    await expect(artist.generateName(input)).rejects.toThrow('Hybrid provider request failed');
  });
});
