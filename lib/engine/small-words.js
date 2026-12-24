/**
 * Small words that tell which language a text is in. The engine asks them about posts, the prompt editor about prompts.
 * They are a hint, never a proof: "de" also stands in English, in "Rio de Janeiro".
 */
export const ENGLISH_WORD = /\b(?:about|and|from|how|our|that|the|their|this|what|when|which|who|why|with|you|your)\b/i;

export const FOREIGN_WORD = /\b(?:au|aux|avec|chez|dans|de|del|della|der|des|di|du|een|ein|eine|el|em|en|es|est|et|gli|het|il|ist|la|las|le|les|los|mit|nel|nicht|och|og|para|por|pour|que|sur|um|un|una|und|une|von|zu|zum)\b/iu;
