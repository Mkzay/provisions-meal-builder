"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { describeFailure, restoreAt, sendJson } from "./api-client";
import { showToast } from "./toast";
import { CreateSavedRecipeInput, SavedRecipe, UpdateSavedRecipeInput } from "./types";

/** Loads the saved recipes. Returns null (after telling the person) when they could not be loaded. */
async function fetchRecipeList(): Promise<SavedRecipe[] | null> {
  try {
    const res = await fetch("/api/notion/recipes", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      return Array.isArray(data.recipes) ? data.recipes : null;
    }
    if (res.status !== 401) {
      showToast({ tone: "error", message: "Couldn't load your saved recipes. Close and reopen the app to try again." });
    }
  } catch (err) {
    console.error("Failed to fetch saved recipes:", err);
    showToast({ tone: "error", message: "Couldn't load your saved recipes. You seem to be offline." });
  }
  return null;
}

export function useSavedRecipes() {
  const { data: session, status } = useSession();
  const [savedRecipes, setSavedRecipes] = useState<SavedRecipe[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const fetchRecipes = useCallback(async () => {
    if (status !== "authenticated") return;
    setIsLoading(true);
    const list = await fetchRecipeList();
    if (list) setSavedRecipes(list);
    setIsLoading(false);
  }, [status]);

  useEffect(() => {
    if (status !== "authenticated") return;
    let active = true;
    void fetchRecipeList().then((list) => {
      if (!active) return;
      if (list) setSavedRecipes(list);
      setIsLoading(false);
    });
    return () => {
      active = false;
    };
  }, [status]);

  const createRecipe = useCallback(
    async (input: CreateSavedRecipeInput): Promise<{ success: boolean; id?: string }> => {
      setIsSaving(true);
      const tempId = `temp-recipe-${Date.now()}`;
      const optimisticRecipe: SavedRecipe = {
        id: tempId,
        name: input.name,
        mealTypes: input.mealTypes,
        mainIngredientId: input.mainIngredientId,
        proteinId: input.proteinId || input.proteinIds?.[0],
        proteinIds: input.proteinIds || (input.proteinId ? [input.proteinId] : []),
        supplementaryId: input.supplementaryId || input.supplementaryIds?.[0],
        supplementaryIds: input.supplementaryIds || (input.supplementaryId ? [input.supplementaryId] : []),
        sourceUrl: input.sourceUrl,
        owner: (session?.user as { owner?: string })?.owner || "User",
        createdAt: new Date().toISOString(),
      };
      setSavedRecipes((prev) => [optimisticRecipe, ...prev]);

      try {
        const res = await fetch("/api/notion/recipes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        if (res.ok) {
          const data = await res.json();
          await fetchRecipes();
          return { success: true, id: data.id };
        }
        setSavedRecipes((prev) => prev.filter((r) => r.id !== tempId));
        showToast({ tone: "error", message: `${input.name} wasn't saved. Please try again.` });
        return { success: false };
      } catch (err) {
        console.error("Failed to create saved recipe:", err);
        setSavedRecipes((prev) => prev.filter((r) => r.id !== tempId));
        showToast({ tone: "error", message: `${input.name} wasn't saved. You seem to be offline.` });
        return { success: false };
      } finally {
        setIsSaving(false);
      }
    },
    [fetchRecipes, session]
  );

  const updateRecipe = useCallback(
    async (id: string, input: UpdateSavedRecipeInput): Promise<{ success: boolean }> => {
      setIsSaving(true);
      setSavedRecipes((prev) =>
        prev.map((r) =>
          r.id === id
            ? {
                ...r,
                name: input.name ?? r.name,
                mealTypes: input.mealTypes ?? r.mealTypes,
                mainIngredientId: input.mainIngredientId !== undefined ? input.mainIngredientId : r.mainIngredientId,
                mainIngredientName: input.mainIngredientName ?? r.mainIngredientName,
                proteinIds: input.proteinIds ?? r.proteinIds,
                proteinNames: input.proteinNames ?? r.proteinNames,
                supplementaryIds: input.supplementaryIds ?? r.supplementaryIds,
                supplementaryNames: input.supplementaryNames ?? r.supplementaryNames,
                sourceUrl: input.sourceUrl !== undefined ? input.sourceUrl : r.sourceUrl,
              }
            : r
        )
      );

      try {
        const res = await fetch("/api/notion/recipes", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, ...input }),
        });
        if (res.ok) {
          await fetchRecipes();
          return { success: true };
        }
        await fetchRecipes();
        showToast({ tone: "error", message: "Your recipe changes weren't saved. Please try again." });
        return { success: false };
      } catch (err) {
        console.error("Failed to update saved recipe:", err);
        await fetchRecipes();
        showToast({ tone: "error", message: "Your recipe changes weren't saved. You seem to be offline." });
        return { success: false };
      } finally {
        setIsSaving(false);
      }
    },
    [fetchRecipes]
  );

  const deleteRecipe = useCallback(
    async (id: string): Promise<{ success: boolean }> => {
      const index = savedRecipes.findIndex((r) => r.id === id);
      if (index < 0) return { success: false };
      const removed = [{ item: savedRecipes[index], index }];
      const name = savedRecipes[index].name;
      const putBack = () => setSavedRecipes((prev) => restoreAt(prev, removed));

      setSavedRecipes((prev) => prev.filter((r) => r.id !== id));

      // Nothing is deleted on the server until the Undo window closes.
      showToast({
        message: `${name} deleted.`,
        actionLabel: "Undo",
        onAction: putBack,
        onExpire: () => {
          void sendJson(`/api/notion/recipes?id=${encodeURIComponent(id)}`, "DELETE", undefined, { keepalive: true }).then((result) => {
            if (result.ok) return;
            putBack();
            showToast({ tone: "error", message: `${name} wasn't deleted, so it's back in your recipes. ${describeFailure(result.reason)}` });
          });
        },
      });
      return { success: true };
    },
    [savedRecipes]
  );

  return {
    savedRecipes,
    isOpen,
    isLoading,
    isSaving,
    openSavedRecipes: () => setIsOpen(true),
    closeSavedRecipes: () => setIsOpen(false),
    fetchRecipes,
    createRecipe,
    updateRecipe,
    deleteRecipe,
  };
}
