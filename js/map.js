// Project map: loads data/projects.geojson and draws one dot per point.
// Popup shows "City, State"; a blank City displays as "Unincorporated".
(function () {
  const map = new maplibregl.Map({
    container: 'project-map',
    style: 'https://tiles.openfreemap.org/styles/dark',
    center: [-110, 45],
    zoom: 2,
    cooperativeGestures: true,
    attributionControl: { compact: true }
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

  map.once('style.load', async () => {
    const data = await (await fetch('data/projects.geojson', { cache: 'no-cache' })).json();
    data.features = data.features.filter(f => f.geometry);

    map.addSource('projects', { type: 'geojson', data });
    map.addLayer({
      id: 'projects',
      type: 'circle',
      source: 'projects',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 2.5, 8, 4.5],
        'circle-color': '#c81616',
        'circle-opacity': 0.85,
        'circle-stroke-color': '#8a8a8a',
        'circle-stroke-width': 1
      }
    });

    const bounds = new maplibregl.LngLatBounds();
    data.features.forEach(f => bounds.extend(f.geometry.coordinates));
    map.fitBounds(bounds, { padding: 40, duration: 0 });

    const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 8 });
    const label = p => [p.City || 'Unincorporated', p.State].filter(Boolean).join(', ');

    map.on('mouseenter', 'projects', e => {
      map.getCanvas().style.cursor = 'pointer';
      const f = e.features[0];
      popup.setLngLat(f.geometry.coordinates).setText(label(f.properties)).addTo(map);
    });
    map.on('mouseleave', 'projects', () => {
      map.getCanvas().style.cursor = '';
      popup.remove();
    });
    map.on('click', 'projects', e => {
      const f = e.features[0];
      popup.setLngLat(f.geometry.coordinates).setText(label(f.properties)).addTo(map);
    });
  });
})();
