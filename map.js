// Import Mapbox
import mapboxgl from 'https://cdn.jsdelivr.net/npm/mapbox-gl@2.15.0/+esm';
// D3
import * as d3 from 'https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm';

// Check that Mapbox GL JS is loaded
console.log('Mapbox GL JS Loaded:', mapboxgl);

// Set your Mapbox access token here
mapboxgl.accessToken = 'pk.eyJ1Ijoicmx5c2Vua28iLCJhIjoiY21wN3JndXJvMDBtcDJ0cHozbzY2eDBheiJ9.R6TwlCKOczEBEcPUmxj-8w';

// Initialize the map
const map = new mapboxgl.Map({
    container: 'map',
    style: 'mapbox://styles/mapbox/streets-v12', 
    center: [-71.09415, 42.36027], // [longitude, latitude] — Cambridge/Boston
    zoom: 12, 
    minZoom: 5, // Minimum allowed zoom
    maxZoom: 18, // Maximum allowed zoom
});

// Zoom Control
map.addControl(new mapboxgl.NavigationControl(), 'top-right');

// Step 5.4 pre-bucket trips by minute-of-day
const departuresByMinute = Array.from({ length: 1440 }, () => []);
const arrivalsByMinute = Array.from({ length: 1440 }, () => []);

// Helper function
function getCoords(station) {
    const point = new mapboxgl.LngLat(+station.lon, +station.lat);   // station as LngLat object
    const { x, y } = map.project(point);                             // project to pixels
    return { cx: x, cy: y };                                         // return SVG-ready attrs
}

// Format minutes-since-midnight as "8:00 AM" / "5:30 PM"
function formatTime(minutes) {
    const date = new Date(0, 0, 0, 0, minutes);
    return date.toLocaleString('en-US', { timeStyle: 'short' });
}

// Minutes elapsed since 12:00 AM that day
function minutesSinceMidnight(date) {
    return date.getHours() * 60 + date.getMinutes();
}

// Pull all trips that fall within ±60 minutes of `minute` from pre-bucketed arrays
function filterByMinute(tripsByMinute, minute) {
    if (minute === -1) {
        return tripsByMinute.flat();
    }

    const minMinute = (minute - 60 + 1440) % 1440;
    const maxMinute = (minute + 60) % 1440;

    if (minMinute > maxMinute) {
        // window wraps around midnight
        const beforeMidnight = tripsByMinute.slice(minMinute);
        const afterMidnight = tripsByMinute.slice(0, maxMinute);
        return beforeMidnight.concat(afterMidnight).flat();
    } else {
        return tripsByMinute.slice(minMinute, maxMinute).flat();
    }
}

// Compute arrivals/departures/totalTraffic per station for a given time filter
function computeStationTraffic(stations, timeFilter = -1) {
    const departures = d3.rollup(
        filterByMinute(departuresByMinute, timeFilter),
        (v) => v.length,
        (d) => d.start_station_id,
    );

    const arrivals = d3.rollup(
        filterByMinute(arrivalsByMinute, timeFilter),
        (v) => v.length,
        (d) => d.end_station_id,
    );

    return stations.map((station) => {
        const id = station.short_name;
        station.arrivals = arrivals.get(id) ?? 0;
        station.departures = departures.get(id) ?? 0;
        station.totalTraffic = station.arrivals + station.departures;
        return station;
    });
}

// Map Load Before Layr Load
map.on('load', async () => {
    // Bike Lanes from Step 2
    const bikeLanePaint = {
        'line-color': '#32D400', // bright green
        'line-width': 3,
        'line-opacity': 0.5,
    };

    // Boston bike lanes
    map.addSource('boston_route', {
        type: 'geojson',
        data: 'https://bostonopendata-boston.opendata.arcgis.com/datasets/boston::existing-bike-network-2022.geojson',
    });

    map.addLayer({
        id: 'bike-lanes-boston',
        type: 'line',
        source: 'boston_route',
        paint: bikeLanePaint,
    });

    // Cambridge bike lanes
    map.addSource('cambridge_route', {
        type: 'geojson',
        data: 'https://raw.githubusercontent.com/cambridgegis/cambridgegis_data/main/Recreation/Bike_Facilities/RECREATION_BikeFacilities.geojson',
    });

    map.addLayer({
        id: 'bike-lanes-cambridge',
        type: 'line',
        source: 'cambridge_route',
        paint: bikeLanePaint,
    });

    // Blue Bikes from Step3
    const svg = d3.select('#map').select('svg');

    // Fetch the stations JSON
    let jsonData;
    try {
        const jsonurl = 'https://dsc106.com/labs/lab07/data/bluebikes-stations.json';
        jsonData = await d3.json(jsonurl);
        console.log('Loaded JSON Data:', jsonData);
    } catch (error) {
        console.error('Error loading JSON:', error);
    }

    // Load trips, parse dates, and bucket them by minute as we go
const trips = await d3.csv(
    'https://dsc106.com/labs/lab07/data/bluebikes-traffic-2024-03.csv',
    (trip) => {
        trip.started_at = new Date(trip.started_at);
        trip.ended_at = new Date(trip.ended_at);

        // Step 5.4: drop each trip into its minute bucket so filtering is fast later
        const startedMinutes = minutesSinceMidnight(trip.started_at);
        const endedMinutes = minutesSinceMidnight(trip.ended_at);
        departuresByMinute[startedMinutes].push(trip);
        arrivalsByMinute[endedMinutes].push(trip);

        return trip;
    },
);
console.log('Loaded trips:', trips.length);

// Compute initial station traffic (no time filter = use all trips)
let stations = computeStationTraffic(jsonData.data.stations);
console.log('Stations with traffic:', stations);

// Scale for circles
const radiusScale = d3
    .scaleSqrt()
    .domain([0, d3.max(stations, (d) => d.totalTraffic)])
    .range([0, 25]);

    // Step 6.1
    // to three steps (arrivals / balanced / mostly departures)
    const stationFlow = d3.scaleQuantize().domain([0, 1]).range([0, 0.5, 1]);

    const circles = svg
    .selectAll('circle')
    .data(stations, (d) => d.short_name)
    .enter()
    .append('circle')
    .attr('r', (d) => radiusScale(d.totalTraffic))
    .style('--departure-ratio', (d) =>
        stationFlow(d.departures / d.totalTraffic),
    )
    .each(function (d) {
        // Step 4.4
        d3.select(this)
            .append('title')
            .text(
                `${d.totalTraffic} trips (${d.departures} departures, ${d.arrivals} arrivals)`,
            );
    });

    // This one updates the circles when zooming in and out
    function updatePositions() {
        circles
            .attr('cx', (d) => getCoords(d).cx)
            .attr('cy', (d) => getCoords(d).cy);
    }

    // Initial position update
    updatePositions();

    // Reposition markers on map interactions
    map.on('move', updatePositions);
    map.on('zoom', updatePositions);
    map.on('resize', updatePositions);
    map.on('moveend', updatePositions);

 // Step 5.3: Update circles based on the current time
function updateScatterPlot(timeFilter) {
    timeFilter === -1
        ? radiusScale.range([0, 25])
        : radiusScale.range([3, 50]);

    const filteredStations = computeStationTraffic(stations, timeFilter);

    circles
        .data(filteredStations, (d) => d.short_name)
        .join('circle')
        .attr('r', (d) => radiusScale(d.totalTraffic))
        .style('--departure-ratio', (d) =>
            stationFlow(d.departures / d.totalTraffic),
        )
        .each(function (d) {
            d3.select(this)
                .select('title')
                .text(
                    `${d.totalTraffic} trips (${d.departures} departures, ${d.arrivals} arrivals)`,
                );
        });
}
// Slider from step5.2
const timeSlider = document.getElementById('time-slider');
const selectedTime = document.getElementById('selected-time');
const anyTimeLabel = document.getElementById('any-time');

function updateTimeDisplay() {
    const timeFilter = Number(timeSlider.value);

    if (timeFilter === -1) {
        selectedTime.textContent = '';
        anyTimeLabel.style.display = 'block';
    } else {
        selectedTime.textContent = formatTime(timeFilter);
        anyTimeLabel.style.display = 'none';
    }

    updateScatterPlot(timeFilter);
}

timeSlider.addEventListener('input', updateTimeDisplay);
updateTimeDisplay();
});