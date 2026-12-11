'use client'

import LeafletMap from '@/components/LeafletMap';
import {
  directionsUrl,
  locationAccuracyLabel,
  hasCoordinates,
  type Addressish,
} from '@/utils/mapLinks';

type Props = {
  address: Addressish;
  /** "Pickup location" / "Delivery location" */
  label: string;
  /** Whose address this is, shown on the map. */
  name?: string;
};

/**
 * Where the captain is going, and the button that takes them there.
 *
 * This replaced an in-app live tracking map that drew the route inside the
 * app. Two reasons it went:
 *
 * 1. It needed the Maps JavaScript and Directions APIs, which Google only
 *    serves to a project with billing attached, and it asked for a fresh route
 *    every twenty seconds while the screen was open. That was the whole of the
 *    app's Google bill.
 * 2. The phone's own Google Maps app does the job better anyway -- spoken
 *    turn-by-turn, live traffic, lane guidance -- and the Navigate button here
 *    hands it the customer's exact pinned coordinates, not a text search.
 *
 * What is left costs nothing: the preview is a keyless Google Maps embed and
 * the button is an ordinary link.
 */
export default function AddressMapPanel({ address, label, name }: Props) {
  const line = [address?.street, address?.city].filter(Boolean).join(', ');

  if (!address || (!line && !hasCoordinates(address))) {
    return (
      <div className="rounded-xl overflow-hidden h-48 bg-gray-100 flex items-center justify-center">
        <div className="text-center">
          <span className="text-4xl mb-2 block">📍</span>
          <p className="text-gray-500 text-sm">No address on this order</p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="relative rounded-xl overflow-hidden h-48">
        <LeafletMap address={address} />
        <div className="absolute left-4 bottom-4 right-4 bg-white shadow-sm rounded-xl px-4 py-2">
          <p className="text-sm font-semibold text-black">{name || label}</p>
          {line && <p className="text-[11px] text-gray-500">{line}</p>}
        </div>
      </div>

      <p className="mt-2 text-[11px] text-gray-500">{locationAccuracyLabel(address)}</p>

      <a
        href={directionsUrl(address)}
        target="_blank"
        rel="noreferrer"
        className="mt-2 flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white"
        style={{ background: 'linear-gradient(to right, #452D9B, #07C8D0)' }}
      >
        Navigate
      </a>
    </div>
  );
}
