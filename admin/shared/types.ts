export const difficulties = ["easy", "medium", "hard"] as const;

export type Difficulty = (typeof difficulties)[number];

export type EditableMeal = {
  name: string;
  ethnicity: string;
  difficulty: Difficulty;
  image: string;
  disliked_by: string[];
  seasonal?: string;
};

export type ImageUpload = {
  data: string;
};

export type SaveMealRequest = {
  originalName: string | null;
  meal: EditableMeal;
  image?: ImageUpload;
};

export type DeleteMealRequest = {
  name: string;
};

export type CatalogResponse = {
  meals: EditableMeal[];
};

export type ApiError = {
  error: string;
};
