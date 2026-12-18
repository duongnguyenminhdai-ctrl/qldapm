"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { useTheme } from "next-themes";

export const AuthSceneContext = createContext({
  isNight: true,
  setIsNight: () => {},
  toggleNight: () => {},
});

export function AuthSceneProvider({ children, initialNight = true }) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const activeTheme = mounted ? resolvedTheme || theme : null;
  const isNight = activeTheme ? activeTheme !== "light" : initialNight;

  const setIsNight = useCallback(
    (next) => {
      const nextNight = typeof next === "function" ? next(isNight) : Boolean(next);
      setTheme(nextNight ? "dark" : "light");
    },
    [isNight, setTheme]
  );

  const toggleNight = useCallback(() => {
    setTheme(isNight ? "light" : "dark");
  }, [isNight, setTheme]);

  return (
    <AuthSceneContext.Provider value={{ isNight, setIsNight, toggleNight }}>
      {children}
    </AuthSceneContext.Provider>
  );
}

export function useAuthScene() {
  return useContext(AuthSceneContext);
}
