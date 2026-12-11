import { useState } from 'react';
import { Star } from 'lucide-react';

export const ratingLabels = ['Very dissatisfied', 'Dissatisfied', 'Average', 'Satisfied', 'Very satisfied'];

export default function RatingStars({ value, onChange, disabled = false }) {
  const [hover, setHover] = useState(0);
  const active = hover || value;
  if (!onChange) return <span className="inline-flex flex-wrap items-center gap-1" aria-label={`${value} out of 5 stars`}>
    {ratingLabels.map((label, index) => <Star key={label} size={17} aria-hidden="true"
      className={index < value ? 'fill-amber-brand text-amber-700' : 'text-slate-400'} />)}
    <span className="ml-1 text-sm font-semibold">{value}/5</span>
  </span>;

  return <fieldset disabled={disabled} className="min-w-0">
    <legend className="mb-2 text-sm font-bold">Maintenance rating</legend>
    <div className="flex flex-wrap" onMouseLeave={() => setHover(0)}>
      {ratingLabels.map((label, index) => {
        const rating = index + 1;
        return <label key={label} className="cursor-pointer" onMouseEnter={() => setHover(rating)}>
          <input type="radio" name="rating" value={rating} className="peer sr-only" checked={value === rating}
            onChange={() => onChange(rating)} required />
          <span className="grid size-11 place-items-center rounded-lg peer-focus-visible:outline-2 peer-focus-visible:outline-royal">
            <Star size={27} aria-hidden="true" className={rating <= active ? 'fill-amber-brand text-amber-700' : 'text-slate-500'} />
          </span>
          <span className="sr-only">{rating} {rating === 1 ? 'star' : 'stars'} — {label}</span>
        </label>;
      })}
    </div>
    <p className="mt-2 text-sm text-muted" aria-live="polite">{active ? ratingLabels[active - 1] : 'Select a rating from 1 to 5 stars.'}</p>
  </fieldset>;
}
