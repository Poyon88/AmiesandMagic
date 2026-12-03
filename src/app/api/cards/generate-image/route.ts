import { NextResponse } from 'next/server';
import { generateImage, GenerateImageError } from '@/lib/ai/generate-image';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { sansRenduPhoto } from '@/lib/ai/card-concepts';

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const {
    prompt,
    referenceImageBase64,
    referenceImageMimeType,
    highRes,
    aspectRatio,
    model,
    illustrationCarte,
  } = (await request.json()) as {
    prompt?: string;
    referenceImageBase64?: string;
    referenceImageMimeType?: string;
    highRes?: boolean;
    aspectRatio?: string;
    model?: string;
    /** Illustration d'une CARTE : jamais de rendu photographique, même si le
     *  prompt a été saisi ou retouché à la main. Les autres usages de la route
     *  (icônes, dos de carte, jetons, bandeaux) ne l'envoient pas. */
    illustrationCarte?: boolean;
  };

  try {
    const result = await generateImage({
      prompt: illustrationCarte && prompt?.trim() ? sansRenduPhoto(prompt) : (prompt ?? ''),
      highRes,
      aspectRatio,
      referenceImageBase64,
      referenceImageMimeType,
      model,
    });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof GenerateImageError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erreur inconnue' },
      { status: 500 },
    );
  }
}
