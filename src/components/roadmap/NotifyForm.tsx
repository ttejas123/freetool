"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

/* Email sign-up for one coming tool; saved in Supabase's tool_notifications table. */

const isEmail = (value: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

/** `line`: a plain underlined field, as on /contact, instead of the rounded one. */
export const NotifyForm = ({
  toolId,
  onDone,
  line = false,
}: {
  toolId: string;
  onDone: () => void;
  line?: boolean;
}) => {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isEmail(email)) {
      setError("Please enter a correct email.");
      setStatus("error");
      return;
    }
    setStatus("sending");
    try {
      const { supabase } = await import("@/lib/supabase");
      const { error: dbError } = await supabase
        .from("tool_notifications")
        .insert([{ tool_id: toolId, email: email.trim() }]);
      // 23505 = already signed up for this tool: treat as success
      if (dbError && dbError.code !== "23505") throw dbError;
      onDone();
    } catch (err) {
      console.error("Notification sign-up failed:", err);
      setError("Something went wrong. Please try again.");
      setStatus("error");
    }
  };

  return (
    <form onSubmit={submit} noValidate className="anim-fade-up">
      <div className={`flex items-center ${
          line
            ? "gap-6 border-b border-gray-300 dark:border-white/20 focus-within:border-gray-900 dark:focus-within:border-white transition-colors"
            : "gap-2 p-1 rounded-full max-w-md bg-ft-mist dark:bg-white/5"
        }`}>
        <label htmlFor={`notify-${toolId}`} className="sr-only">
          Email address
        </label>
        <input
          id={`notify-${toolId}`}
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@email.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (status === "error") setStatus("idle");
          }}
          autoFocus={!line}
          aria-invalid={status === "error"}
          aria-describedby={
            status === "error" ? `notify-error-${toolId}` : undefined
          }
          className={`flex-1 min-w-0 bg-transparent text-gray-900 dark:text-white outline-none ${
            line
              ? "py-3 text-xl md:text-2xl font-light tracking-[-0.015em] placeholder:text-gray-400 dark:placeholder:text-gray-500"
              : "px-4 text-sm placeholder:text-ft-purple/70"
          }`}
        />
        <button
          type="submit"
          disabled={status === "sending"}
          className={`shrink-0 transition-opacity disabled:opacity-60 ${
            line
              ? "py-3 text-base md:text-lg text-gray-900 dark:text-white hover:opacity-60"
              : "rounded-full bg-ft-purple text-white px-5 py-2.5 text-sm font-medium hover:opacity-90"
          }`}
        >
          {status === "sending" ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            "Notify me"
          )}
        </button>
      </div>
      {status === "error" && (
        <p
          id={`notify-error-${toolId}`}
          className={`mt-2 text-rose-600 ${line ? "text-sm" : "pl-4 text-xs"}`}
        >
          {error}
        </p>
      )}
    </form>
  );
};
