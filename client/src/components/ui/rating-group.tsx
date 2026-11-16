"use client";

import { RatingGroup } from "@ark-ui/react/rating-group";
import { StarIcon } from "lucide-react";

const ratingLabels = ["Very poor", "Poor", "Fair", "Good", "Excellent"];

const translations = {
  ratingValueText(rating: number) {
    return `${rating} ${rating === 1 ? "star" : "stars"} — ${ratingLabels[rating - 1]}`;
  },
};

type FeedbackRatingProps = {
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
};

export default function FeedbackRating({ value, onChange, disabled = false }: FeedbackRatingProps) {
  const label = ratingLabels[value - 1];

  return (
    <RatingGroup.Root
      name="feedback-rating"
      count={ratingLabels.length}
      value={value}
      onValueChange={({ value: nextRating }) => onChange(nextRating)}
      translations={translations}
      allowHalf={false}
      disabled={disabled}
      required
      className="rounded-xl border border-brand-deep-100 bg-brand-deep-50 px-2 py-4 text-center sm:p-5"
    >
      <RatingGroup.Label className="block text-sm font-semibold text-ink">
        Your rating <span className="text-ink-soft">(required)</span>
      </RatingGroup.Label>

      <RatingGroup.Control
        aria-required="true"
        className="mx-auto mt-2 grid w-full max-w-60 grid-cols-5 gap-0.5 sm:gap-1"
      >
        <RatingGroup.Context>
          {({ items }) => items.map((item) => (
            <RatingGroup.Item
              key={item}
              index={item}
              className="group grid h-11 min-w-0 cursor-pointer place-items-center rounded-lg text-ink-soft data-highlighted:text-rating-star data-disabled:cursor-not-allowed data-disabled:opacity-60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-deep-700 motion-safe:transition-transform motion-safe:hover:scale-105 data-disabled:hover:scale-100"
            >
              <StarIcon aria-hidden="true" className="size-7 group-data-highlighted:fill-current" strokeWidth={1.7} />
            </RatingGroup.Item>
          ))}
        </RatingGroup.Context>
        <RatingGroup.HiddenInput />
      </RatingGroup.Control>

      <p className="mt-2 text-sm leading-5 text-ink-soft">
        {label ? (
          <>
            <span className="font-semibold text-ink">{value} out of 5</span>
            {" · "}{label}
          </>
        ) : "Select a star rating."}
      </p>
    </RatingGroup.Root>
  );
}
