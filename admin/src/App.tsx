import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  ChefHat,
  ImagePlus,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { ApiError, CatalogResponse, Difficulty, EditableMeal, ImageUpload } from "../shared/types";

const EMPTY_MEAL: EditableMeal = {
  name: "",
  ethnicity: "American",
  difficulty: "easy",
  image: "",
  disliked_by: [],
};

const difficultyOptions: { value: Difficulty; title: string; detail: string }[] = [
  { value: "easy", title: "Easy", detail: "Quick weeknight" },
  { value: "medium", title: "Medium", detail: "Some cooking" },
  { value: "hard", title: "Hard", detail: "Weekend energy" },
];

type DifficultyFilter = "all" | Difficulty;

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  const result: unknown = await response.json();
  if (!response.ok) {
    const apiError = result as Partial<ApiError>;
    throw new Error(typeof apiError?.error === "string" ? apiError.error : "The request failed.");
  }
  return result as T;
}

function imageSource(path: string) {
  const filename = path
    .split("/")
    .pop()
    ?.replace(/\.png\.png$/, ".webp")
    .replace(/\.png$/, ".webp");
  return filename ? `/api/assets/${encodeURIComponent(filename)}` : "";
}

function blobAsBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(new Error("The image could not be read."));
    reader.readAsDataURL(blob);
  });
}

async function prepareImage(file: File): Promise<ImageUpload> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
  if (file.size > 20 * 1024 * 1024) throw new Error("Choose an image smaller than 20 MB.");

  const bitmap = await createImageBitmap(file);
  const maxDimension = 1600;
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot prepare the image.");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("The image could not be converted."))), "image/webp", 0.86);
  });
  return { data: await blobAsBase64(blob) };
}

function cloneMeal(meal: EditableMeal): EditableMeal {
  return { ...meal, disliked_by: [...meal.disliked_by] };
}

export function App() {
  const [meals, setMeals] = useState<EditableMeal[]>([]);
  const [draft, setDraft] = useState<EditableMeal>(cloneMeal(EMPTY_MEAL));
  const [originalName, setOriginalName] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [difficultyFilter, setDifficultyFilter] = useState<DifficultyFilter>("all");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("");
  const [newPerson, setNewPerson] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const formRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void api<CatalogResponse>("/api/meals")
      .then(({ meals: catalog }) => setMeals(catalog))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load recipes."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!imageFile) {
      setImagePreview("");
      return;
    }
    const url = URL.createObjectURL(imageFile);
    setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  const people = useMemo(
    () => [...new Set(meals.flatMap((meal) => meal.disliked_by))].sort((a, b) => a.localeCompare(b)),
    [meals],
  );
  const selectablePeople = useMemo(
    () => [...new Set([...people, ...draft.disliked_by])].sort((a, b) => a.localeCompare(b)),
    [draft.disliked_by, people],
  );
  const cuisines = useMemo(() => {
    const counts = new Map<string, number>();
    for (const meal of meals) counts.set(meal.ethnicity, (counts.get(meal.ethnicity) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
  }, [meals]);
  const filteredMeals = useMemo(() => {
    const term = query.trim().toLowerCase();
    return meals
      .filter(
        (meal) =>
          (difficultyFilter === "all" || meal.difficulty === difficultyFilter) &&
          (!term || `${meal.name} ${meal.ethnicity}`.toLowerCase().includes(term)),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [difficultyFilter, meals, query]);

  const difficultyCounts = useMemo(
    () => ({
      all: meals.length,
      easy: meals.filter((meal) => meal.difficulty === "easy").length,
      medium: meals.filter((meal) => meal.difficulty === "medium").length,
      hard: meals.filter((meal) => meal.difficulty === "hard").length,
    }),
    [meals],
  );

  function startNew() {
    setDraft(cloneMeal(EMPTY_MEAL));
    setOriginalName(null);
    setImageFile(null);
    setError("");
    setNotice("");
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function editMeal(meal: EditableMeal) {
    setDraft(cloneMeal(meal));
    setOriginalName(meal.name);
    setImageFile(null);
    setError("");
    setNotice("");
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function patchDraft(patch: Partial<EditableMeal>) {
    setDraft((current) => ({ ...current, ...patch }));
  }

  function toggleDislike(person: string) {
    patchDraft({
      disliked_by: draft.disliked_by.includes(person)
        ? draft.disliked_by.filter((name) => name !== person)
        : [...draft.disliked_by, person],
    });
  }

  function addPerson() {
    const person = newPerson.trim();
    if (!person) return;
    if (!draft.disliked_by.some((name) => name.toLowerCase() === person.toLowerCase())) {
      patchDraft({ disliked_by: [...draft.disliked_by, person] });
    }
    setNewPerson("");
  }

  async function saveMeal(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!draft.name.trim()) return setError("Give the meal a name.");
    if (!draft.ethnicity.trim()) return setError("Choose or enter a cuisine.");
    if (!originalName && !imageFile) return setError("Add an image for the new meal.");

    setSaving(true);
    try {
      const image = imageFile ? await prepareImage(imageFile) : undefined;
      const result = await api<CatalogResponse>("/api/meals", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ originalName, meal: draft, image }),
      });
      setMeals(result.meals);
      const saved = result.meals.find((meal) => meal.name === draft.name.trim());
      if (saved) {
        setDraft(cloneMeal(saved));
        setOriginalName(saved.name);
      }
      setImageFile(null);
      setNotice(`${draft.name.trim()} saved to meals.json.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The recipe could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteMeal() {
    if (!originalName || !window.confirm(`Remove “${originalName}” from the recipe rotation?`)) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await api<CatalogResponse>("/api/meals", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: originalName }),
      });
      setMeals(result.meals);
      setDraft(cloneMeal(EMPTY_MEAL));
      setOriginalName(null);
      setImageFile(null);
      setNotice(`${originalName} removed from meals.json.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The recipe could not be removed.");
    } finally {
      setSaving(false);
    }
  }

  const visibleImage = imagePreview || imageSource(draft.image);

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-mark"><ChefHat aria-hidden="true" /></div>
        <div>
          <p className="eyebrow">Local workspace tool</p>
          <h1>Recipe Admin</h1>
        </div>
        <span className="local-badge"><span /> Local only</span>
      </header>

      <div className="workspace">
        <aside className="catalog-panel">
          <div className="panel-heading">
            <div>
              <h2>Recipes</h2>
              <p>{meals.length} in rotation</p>
            </div>
            <button className="icon-button primary" type="button" onClick={startNew} aria-label="Add recipe">
              <Plus aria-hidden="true" />
            </button>
          </div>
          <div className="catalog-filters" aria-label="Filter recipes by difficulty">
            {([
              ["all", "All"],
              ["easy", "Easy"],
              ["medium", "Med"],
              ["hard", "Hard"],
            ] as const).map(([value, label]) => (
              <button
                type="button"
                className={difficultyFilter === value ? "active" : ""}
                aria-pressed={difficultyFilter === value}
                key={value}
                onClick={() => setDifficultyFilter(value)}
              >
                <span>{label}</span>
                <small>{difficultyCounts[value]}</small>
              </button>
            ))}
          </div>
          <label className="search-box">
            <Search aria-hidden="true" />
            <span className="sr-only">Search recipes</span>
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search recipes…" />
            {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><X /></button>}
          </label>

          <div className="recipe-list">
            {loading && <div className="empty-state"><LoaderCircle className="spin" /> Loading recipes…</div>}
            {!loading && filteredMeals.length === 0 && <div className="empty-state">No matching recipes.</div>}
            {filteredMeals.map((meal) => (
              <button
                className={`recipe-row ${originalName === meal.name ? "selected" : ""}`}
                type="button"
                key={meal.name}
                onClick={() => editMeal(meal)}
              >
                <img src={imageSource(meal.image)} alt="" />
                <span>
                  <strong>{meal.name}</strong>
                  <small>{meal.ethnicity} · {meal.difficulty}</small>
                </span>
                <Pencil aria-hidden="true" />
              </button>
            ))}
          </div>
        </aside>

        <section className="editor-panel" ref={formRef}>
          <div className="editor-heading">
            <div>
              <p className="eyebrow">{originalName ? "Editing recipe" : "New recipe"}</p>
              <h2>{originalName ?? "Add something delicious"}</h2>
            </div>
            {originalName && (
              <button className="danger-button" type="button" onClick={() => void deleteMeal()} disabled={saving}>
                <Trash2 aria-hidden="true" /> Remove
              </button>
            )}
          </div>

          <form onSubmit={(event) => void saveMeal(event)}>
            <div className="editor-grid">
              <div className="fields-column">
                <label className="field-label">
                  <span>Recipe name</span>
                  <input
                    autoFocus
                    value={draft.name}
                    onChange={(event) => patchDraft({ name: event.target.value })}
                    placeholder="e.g. Vegetable curry"
                    maxLength={120}
                  />
                </label>

                <fieldset>
                  <legend>Difficulty</legend>
                  <div className="segmented-options">
                    {difficultyOptions.map((option) => (
                      <button
                        key={option.value}
                        className={draft.difficulty === option.value ? "active" : ""}
                        type="button"
                        onClick={() => patchDraft({ difficulty: option.value })}
                      >
                        {draft.difficulty === option.value && <Check aria-hidden="true" />}
                        <strong>{option.title}</strong>
                        <small>{option.detail}</small>
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset>
                  <legend>Cuisine</legend>
                  <div className="chips">
                    {cuisines.map((cuisine) => (
                      <button
                        type="button"
                        className={draft.ethnicity === cuisine ? "chip selected" : "chip"}
                        aria-pressed={draft.ethnicity === cuisine}
                        key={cuisine}
                        onClick={() => patchDraft({ ethnicity: cuisine })}
                      >
                        {cuisine}
                      </button>
                    ))}
                  </div>
                  <label className="compact-input">
                    <span>Or enter another cuisine</span>
                    <input value={draft.ethnicity} onChange={(event) => patchDraft({ ethnicity: event.target.value })} maxLength={80} />
                  </label>
                </fieldset>

                <fieldset>
                  <legend>Who isn’t a fan?</legend>
                  <p className="field-hint">Tap a chip for each person who would rather skip this meal.</p>
                  <div className="chips people-chips">
                    {selectablePeople.map((person) => (
                      <button
                        type="button"
                        className={draft.disliked_by.includes(person) ? "chip selected" : "chip"}
                        aria-pressed={draft.disliked_by.includes(person)}
                        key={person}
                        onClick={() => toggleDislike(person)}
                      >
                        {draft.disliked_by.includes(person) && <Check aria-hidden="true" />}
                        {person}
                      </button>
                    ))}
                    {selectablePeople.length === 0 && <span className="field-hint">No people have been added yet.</span>}
                  </div>
                  <div className="inline-add">
                    <input
                      value={newPerson}
                      onChange={(event) => setNewPerson(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          addPerson();
                        }
                      }}
                      placeholder="Add a person"
                      maxLength={60}
                    />
                    <button type="button" onClick={addPerson}>Add</button>
                  </div>
                </fieldset>

                <label className="field-label optional-field">
                  <span>Season <small>Optional</small></span>
                  <input
                    value={draft.seasonal ?? ""}
                    onChange={(event) => patchDraft({ seasonal: event.target.value || undefined })}
                    placeholder="e.g. Sept–Mar"
                    maxLength={80}
                  />
                </label>
              </div>

              <div className="image-column">
                <span className="field-title">Recipe image</span>
                <label className={`image-drop ${visibleImage ? "has-image" : ""}`}>
                  {visibleImage ? (
                    <img src={visibleImage} alt="Recipe preview" />
                  ) : (
                    <span className="upload-prompt">
                      <span><ImagePlus aria-hidden="true" /></span>
                      <strong>Choose an image</strong>
                      <small>JPEG, PNG, or WebP</small>
                    </span>
                  )}
                  <span className="image-action"><Upload aria-hidden="true" /> {visibleImage ? "Replace image" : "Upload image"}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(event) => setImageFile(event.target.files?.[0] ?? null)}
                  />
                </label>
                <p className="image-note">Images are resized and saved as a new WebP file in <code>web/public/assets</code>.</p>
              </div>
            </div>

            {(error || notice) && (
              <div className={error ? "message error" : "message success"} role={error ? "alert" : "status"}>
                {error ? <AlertCircle aria-hidden="true" /> : <Check aria-hidden="true" />}
                {error || notice}
              </div>
            )}

            <div className="form-actions">
              <span>Changes write directly to your local project.</span>
              <button className="save-button" type="submit" disabled={saving || loading}>
                {saving ? <LoaderCircle className="spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
                {saving ? "Saving…" : "Save recipe"}
              </button>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}
