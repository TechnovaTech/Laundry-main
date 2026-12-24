import { useEffect, useState } from 'react';

/**
 * Despite the name this is not Leaflet -- it is a keyless Google Maps embed,
 * which costs nothing to show.
 *
 * It centres on the pin the customer dropped when there is one. Searching by
 * address text is what put the marker a street or two away: Google guesses at
 * a long road, and the customer then sees a map that is not their door.
 */
interface LeafletMapProps {
  address: {
    street?: string;
    city?: string;
    state?: string;
    pincode?: string;
    latitude?: number;
    longitude?: number;
  };
}

function hasCoordinates(address: LeafletMapProps['address']): boolean {
  return (
    !!address &&
    typeof address.latitude === 'number' &&
    typeof address.longitude === 'number' &&
    Number.isFinite(address.latitude) &&
    Number.isFinite(address.longitude)
  );
}

const LeafletMap = ({ address }: LeafletMapProps) => {
  const [mapUrl, setMapUrl] = useState('');

  useEffect(() => {
    // The pin is exact, so it earns a closer zoom; a text match does not.
    const query = hasCoordinates(address)
      ? `${address.latitude},${address.longitude}`
      : [address.street?.trim(), address.city?.trim(), address.state?.trim(), address.pincode?.trim(), 'India']
          .filter(Boolean)
          .join(', ');
    const zoom = hasCoordinates(address) ? 18 : 13;

    setMapUrl(`https://maps.google.com/maps?q=${encodeURIComponent(query)}&t=&z=${zoom}&ie=UTF8&iwloc=&output=embed`);
  }, [address]);

  if (!mapUrl) {
    return (
      <div className="w-full h-full rounded-xl bg-gray-100 flex items-center justify-center">
        <p className="text-gray-500">Loading map...</p>
      </div>
    );
  }

  return (
    <iframe
      src={mapUrl}
      width="100%"
      height="100%"
      style={{ border: 0 }}
      allowFullScreen
      loading="lazy"
      referrerPolicy="no-referrer-when-downgrade"
      className="w-full h-full rounded-xl"
      title="Address Location Map"
    />
  );
};

export default LeafletMap;
