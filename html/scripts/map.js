//grab US map 
const map = {map:"https://cdn.jsdelivr.net/npm/us-atlas@3/states-albers-10m.json"}

//set width, height
const width  = 1300;
const height = 650;

//select svg
const svg  = d3.select("svg")
        .attr("width", width)
        .attr("height", height)
        .attr("viewBox", `-40 -20 ${width} ${height}`)

const hypotenuse = Math.sqrt(width * width + height * height);

// must be hard-coded to match our topojson projection
const projection = d3.geoAlbersUsa().scale(1300).translate([487.5, 305]);

//scaling radius of airport bubble sizes represented by number of flights
const airportScale = d3.scaleSqrt()
    // .range([4, 18])
    .range([3, 30])

//scale for lines between airports
const lineScale = d3.scaleLinear()
    .domain([0, hypotenuse])
    .range([1, 10])

//scale for avg delay time
const colorScale = d3.scaleLinear()
    .range(["lightyellow", "Darkred"])
    .interpolate(d3.interpolateHsl)
    .clamp(true);

// have these already created for easier drawing
const g = {
  basemap:     svg.select("g#basemap"),
  flights:     svg.select("g#flights"),
  airports:    svg.select("g#airports"),
  routeLabels: svg.select("g#route-labels"),
  voronoi:     svg.select("g#voronoi")
};

const tooltip = d3.select("body")
  .append("div")
  .attr("class", "tooltip");  

//title
// svg.append("text")
//       .attr("x", 270)
//       .attr("y", 0)
//       .text("US Airports: Total Flights, Average Departure Time, and Flight Paths")
//       .attr("font-weight", "bold");

//subtitle
// svg.append("text")
//       .attr("x", 300)
//       .attr("y",20)
//       .text("*Hover over bubbles to view airport information and flight paths")
//       .attr("font-style", "italic");

// load and draw base map
d3.json(map.map).then(drawMap);

//read in data - load the airport and flight data together
const promises = [
d3.csv("data/df_airport.csv", d => ({

  ORIGIN_AIRPORT_ID: d.ORIGIN_AIRPORT_ID, 
  ORIGIN_CITY_NAME: d.ORIGIN_CITY_NAME, 
  ORIGIN_STATE_ABR: d.ORIGIN_STATE_ABR,
  ORIGIN_TOTAL_FLIGHTS: +d.ORIGIN_TOTAL_FLIGHTS, 
  ORIGIN_NUM_DEP_DEL: +d.ORIGIN_NUM_DEP_DEL, 
  ORIGIN_AVG_DEP_DELAY: +d.ORIGIN_AVG_DEP_DELAY, 
  ORIGIN_AIRPORT_NAME: d.ORIGIN_AIRPORT_NAME,
  ORIGIN_AIRPORT_STATE: d.ORIGIN_AIRPORT_STATE, 
  ORIGIN_LATITUDE: +d.ORIGIN_LATITUDE, 
  ORIGIN_LONGITUDE: +d.ORIGIN_LONGITUDE

})), 
d3.csv("data/df_origin_destination.csv", d=>({
  ORIGIN_AIRPORT_ID: d.ORIGIN_AIRPORT_ID,
  DEST_AIRPORT_ID: d.DEST_AIRPORT_ID,
  ROUTE_AVG_DEP_DELAY: +d.ROUTE_AVG_DEP_DELAY,
  ROUTE_TOTAL_FLIGHTS: +d.ROUTE_TOTAL_FLIGHTS,
  ROUTE_NUM_DEP_DEL: +d.ROUTE_NUM_DEP_DEL
}))]

//process data for df_airport and df_origin_destination
Promise.all(promises).then(processData)

function processData(values) {
  console.assert(values.length === 2);

  let airports = values[0];
  let flights  = values[1];

  // Compute one-line weighted expected departure delay per flight for airports:
  // Score_i = (N_i * E_i + m * E_0) / (N_i + m), where E_i = (D_i / N_i) * avg_delay_i
  const priorAirportFlights = 5000;
  const totalFlightsAll = d3.sum(airports, d => d.ORIGIN_TOTAL_FLIGHTS);
  const totalExpectedDelayAll = d3.sum(airports, d => d.ORIGIN_NUM_DEP_DEL * d.ORIGIN_AVG_DEP_DELAY);
  const globalExpectedDelay = totalFlightsAll > 0 ? totalExpectedDelayAll / totalFlightsAll : 0;

  airports.forEach(d => {
    //set coordinates to match topojson projection
    const coords_origin = projection([d.ORIGIN_LONGITUDE,d.ORIGIN_LATITUDE]);
    d.x = coords_origin[0]
    d.y = coords_origin[1]

    const rawExpectedDelay = d.ORIGIN_TOTAL_FLIGHTS > 0
      ? (d.ORIGIN_NUM_DEP_DEL / d.ORIGIN_TOTAL_FLIGHTS) * d.ORIGIN_AVG_DEP_DELAY
      : globalExpectedDelay;
    d.EXPECTED_DEP_DELAY = (d.ORIGIN_TOTAL_FLIGHTS * rawExpectedDelay + priorAirportFlights * globalExpectedDelay)
      / (d.ORIGIN_TOTAL_FLIGHTS + priorAirportFlights);

    d.flights = []; //to keep track of flights
  });

  // Compute matching weighted expected departure delay per flight for routes
  const priorRouteFlights = 500;
  const totalRouteFlightsAll = d3.sum(flights, d => d.ROUTE_TOTAL_FLIGHTS);
  const totalRouteExpectedDelayAll = d3.sum(flights, d => d.ROUTE_NUM_DEP_DEL * Math.max(0, d.ROUTE_AVG_DEP_DELAY));
  const globalRouteExpectedDelay = totalRouteFlightsAll > 0
    ? totalRouteExpectedDelayAll / totalRouteFlightsAll
    : globalExpectedDelay;

  flights.forEach(d => {
    const rawRouteExpected = d.ROUTE_TOTAL_FLIGHTS > 0
      ? (d.ROUTE_NUM_DEP_DEL / d.ROUTE_TOTAL_FLIGHTS) * Math.max(0, d.ROUTE_AVG_DEP_DELAY)
      : globalRouteExpectedDelay;
    d.ROUTE_EXPECTED_DEP_DELAY = (d.ROUTE_TOTAL_FLIGHTS * rawRouteExpected + priorRouteFlights * globalRouteExpectedDelay)
      / (d.ROUTE_TOTAL_FLIGHTS + priorRouteFlights);
  });

  console.log("airports: " + airports.length);
  console.log(" flights: " + flights.length);

  // convert airports array into map for fast lookup
  let id = new Map(airports.map(node => [node.ORIGIN_AIRPORT_ID, node]));

  // grab info on source and target from flights based on airports id
  flights.forEach(function(link) {
    link.source = id.get(link.ORIGIN_AIRPORT_ID);
    link.target = id.get(link.DEST_AIRPORT_ID);
  });

  //check values
  console.log("id", id)
  console.log("airports", airports)

  //so can have smaller circles sit on top if they overlap
  airports.sort((a, b) => d3.descending(a.ORIGIN_TOTAL_FLIGHTS, b.ORIGIN_TOTAL_FLIGHTS));


  // done filtering airports can draw
  drawAirports(airports);
  //add legend for bubble sizes
  addLegendForBubbles();

  //add legend for bubble colors
  addColorLegend(); 
  //highlight paths, add tooltips, etc. 
  drawPolygons(airports);
  //draw flight paths
  const flightPathByKey = drawFlights(airports, flights);
  //enable source -> destination minimum-delay route finder
  setupRouteFinder(airports, flights, id, flightPathByKey);
}

// draws the underlying map
function drawMap(map) {

  // run topojson on remaining states and adjust projection
  let land = topojson.merge(map, map.objects.states.geometries);

  // use null projection; data is already projected
  let path = d3.geoPath();

  // draw base map
  g.basemap.append("path")
    .datum(land)
    .attr("class", "land")
    .attr("d", path);

  // draw interior borders
  g.basemap.append("path")
    .datum(topojson.mesh(map, map.objects.states, (a, b) => a !== b))
    .attr("class", "border interior")
    .attr("d", path);

  // draw exterior borders
  g.basemap.append("path")
    .datum(topojson.mesh(map, map.objects.states, (a, b) => a === b))
    .attr("class", "border exterior")
    .attr("d", path);
}

//draw bubbles for airport
function drawAirports(airports) {
  // adjust scale
  const extent = d3.extent(airports, d => d.ORIGIN_TOTAL_FLIGHTS);
  airportScale.domain(extent);

  //get domain for color scale for weighted expected departure delay
  const delay_domain = d3.extent(airports, d => d.EXPECTED_DEP_DELAY);
  colorScale.domain(delay_domain);

  console.log(delay_domain)

  // draw airport bubbles
  g.airports.selectAll("circle.airport")
    .data(airports, d => d.id)
    .join("circle")
      .attr("r",  d => airportScale(d.ORIGIN_TOTAL_FLIGHTS))
      .attr("cx", d => d.x) 
      .attr("cy", d => d.y)
      .attr("class", "airport")
      .style("fill", d => colorScale(d.EXPECTED_DEP_DELAY))
      .each(function(d) {
        // adds the circle object to our airport
        // makes it fast to select airports on hover
        d.bubble = this;
      });

}

//add legend for bubble sizes
function addLegendForBubbles(){
  
  //labels to show in legend
  const valuesToShow = [1000, 500000, 3000000]
  

  //setting up
  const legend = svg.append("g")
      //.attr("fill", "#777")
      .attr("transform", "translate(1050,650)")
      .attr("text-anchor", "middle")
      .style("font", "12px sans-serif")
    .selectAll()
      .data(valuesToShow)
    .join("g");

  //add circle sizes
  legend.append("circle")
      .attr("fill", "none")
      .attr("stroke", "#ccc")
      .attr("cy", d => -170 + -airportScale(d))
      .attr("r", airportScale);

  
  //add text
  legend.append("text")
      .attr("y", d => -2 * airportScale(d))
      .attr("dy", "-14.3em")
      .text( d3.format("~s") );

  //legend title
   legend.append("text")
      .attr("y", -195 + airportScale(100))
      .attr("dy", "-4.3em")
      .text("Number of Flights")
      .style("font", "13px sans-serif")
      .attr("font-weight", "bold");
      
}

//add legend for bubble colors -> yellow shorter delay, red longer avg delay
function addColorLegend(){
  var legend = d3.legendColor()
    .orient('horizontal')
    .cells(100) //adding lots of colors cells to look like blends together
    .shapeWidth(2)  // making color cells tiny
    .shapePadding(0) //remove any spaces between color boxes
    .scale(colorScale)
    .labels(function({
      i,
      genLength,
      generatedLabels
    }) {
      if (i === 0 || i == genLength - 1)
      {
        generatedLabels[0] = d3.format(".1f")(generatedLabels[0])
        generatedLabels[genLength - 1] = d3.format(".1f")(generatedLabels[genLength - 1])
        return generatedLabels[i]
      }
      
    }); //only inlcude labels for first and last value
    
  //setting up + call legend
  const colorLegend = svg.append("g")
  .attr("class", "legendSequential")
    // .attr("transform", "translate(860,630)")
    .attr("transform", "translate(950,550)")
    .style("font", "12px sans-serif")
    .call(legend); //call legends

  //adding title for legend
  colorLegend.append("text")
      .attr("transform", "translate(13)")
      .attr("y", -10 + airportScale(100))
      .attr("dy", "-0.07em")
      .text("Expected Delay (min/flight)")
      .style("font", "13px sans-serif")
      .attr("font-weight", "bold");

}

// highlight flight paths + airports, add tooltips, etc. 
function drawPolygons(airports) {
  // convert array of airports into geojson format
  const geojson = airports.map(function(airport) {
    return {
      type: "Feature",
      properties: airport,
      geometry: {
        type: "Point",
        coordinates: [airport.ORIGIN_LONGITUDE, airport.ORIGIN_LATITUDE]
      }
    };
  });



const maxRadiusDegrees = 1; //how much it reaches around -> smaller -> able to still select overlapping or tight-knit circles
// calculate voronoi polygons
const polygons = d3.geoVoronoi().polygons(geojson);
const pathGenerator = d3.geoPath(projection);

//Create a <clipPath> circle for each airport
//so only area around it circle will register so not ignoring any bubbles if hovered over
const defs = g.voronoi.append("defs");

//generating clip path circle
defs.selectAll("clipPath")
  .data(polygons.features)
  .enter()
  .append("clipPath")
  .attr("id", (d, i) => `clip-voronoi-${i}`)
  .append("path")
  .attr("d", d => {
    const center = d.properties.site.geometry.coordinates;
    const circle = d3.geoCircle().center(center).radius(maxRadiusDegrees)();
    return pathGenerator(circle);
  });


  //for voronoi sections, when hovered over -> highlight, tooltip, etc. 
  g.voronoi.selectAll("path.voronoi")
    .data(polygons.features)
    .enter()
    .append("path")
    .attr("d", d3.geoPath(projection))
    .attr("clip-path", (d, i) => `url(#clip-voronoi-${i})`)
    .attr("class", "voronoi")
    .on("mouseover", function(d) {
      let airport = d.properties.site.properties;

      d3.select(airport.bubble)
        .classed("highlightbubble", true);

      d3.selectAll(airport.flights)
        .classed("highlight", true)
        .raise();

    const svgRect = svg.node().getBoundingClientRect();
    const pageX = svgRect.left + airport.x + window.pageXOffset + 8; //offset
    const pageY = svgRect.top  + airport.y + window.pageYOffset - 8; //offset

    tooltip
      .style("left", `${pageX + 60}px`)
      .style("top",  `${pageY - 14}px`)
      .style("opacity", 1) 
      .html(`
        <strong style="margin:0; font-size: 15px;">Airport: ${airport.ORIGIN_AIRPORT_NAME}</strong>
        <p style="margin:0; font-size: 13px;">Total Flights: ${d3.format(",")(airport.ORIGIN_TOTAL_FLIGHTS)}</p>
        <p style="margin:0; font-size: 13px;">Expected Delay Score: ${d3.format(".1f")(airport.EXPECTED_DEP_DELAY)} min/flight</p>
        <p style="margin:0; font-size: 13px;">Avg Delay (when delayed): ${d3.format("d")(airport.ORIGIN_AVG_DEP_DELAY)} min</p>
        <p style="margin:0; font-size: 13px;">% of Flights Delayed: ${d3.format("d")(((airport.ORIGIN_NUM_DEP_DEL)/(airport.ORIGIN_TOTAL_FLIGHTS)) * 100)}%</p>
      `);
  
    })
    .on("mouseout", function(d) {
      let airport = d.properties.site.properties;

      d3.select(airport.bubble)
        .classed("highlightbubble", false);

      d3.selectAll(airport.flights)
        .classed("highlight", false);

       tooltip.style("opacity", 0); 
    })
}

// Draw flight paths
function drawFlights(airports, flights) {
  // break each flight between airports into multiple segments
  let bundle = generateSegments(airports, flights);

  let line = d3.line()
    .curve(d3.curveBundle)
    .x(airport => airport.x)
    .y(airport => airport.y);

  // https://github.com/d3/d3-force
  let layout = d3.forceSimulation()
    // settle at a layout faster
    .alphaDecay(0.25)
    // nearby nodes attract each other
    .force("charge", d3.forceManyBody()
      .strength(10)
      .theta(0.9)
      .distanceMax(airportScale.range()[1] * 2)
    )
    // edges want to be as short as possible
    // prevents too much stretching
    .force("link", d3.forceLink()
      .strength(0.7)
      .distance(0)
    )
    .stop(); //stop so no animation will be done

  layout.nodes(bundle.nodes).force("link").links(bundle.links);

  // Instead of doing animation of movement of path curves, will render layout -> keeping number small so less time to wait
  for (let i = 0; i < 3; ++i) {
    layout.tick();
  }

  //draw paths
  const flightPathByKey = new Map();
   let links = g.flights.selectAll("path.flight")
    .data(bundle.paths)
    .enter()
    .append("path")
    .attr("d", line)
    .attr("class", "flight")
    .style("stroke", d => colorScale(d.expectedDepDelay))
    .each(function(d) {
      // adds the path object to our source airport
      // makes it fast to select outgoing paths
      d[0].flights.push(this);
      flightPathByKey.set(`${d.originId}->${d.destId}`, this);
    });

  return flightPathByKey;
}


// Turns a single edge into several segments that can
// be used for simple edge bundling.
function generateSegments(nodes, links) {
  // generate separate graph for edge bundling
  // nodes: all nodes including control nodes
  // links: all individual segments (source to target)
  // paths: all segments combined into single path for drawing
  let bundle = {nodes: [], links: [], paths: []};

  // make existing nodes fixed
  bundle.nodes = nodes.map(function(d, i) {
    d.fx = d.x;
    d.fy = d.y;
    return d;
  });

  links.forEach(function(d, i) {
    // calculate the distance between the source and target
    let length = distance(d.source, d.target);

    // calculate total number of inner nodes for this link
    let total = Math.round(lineScale(length));

    // create scales from source to target
    let xscale = d3.scaleLinear()
      .domain([0, total + 1]) // source, inner nodes, target
      .range([d.source.x, d.target.x]);

    let yscale = d3.scaleLinear()
      .domain([0, total + 1])
      .range([d.source.y, d.target.y]);

    // initialize source node
    let source = d.source;
    let target = null;

    // add all points to local path
    let local = [source];

    for (let j = 1; j <= total; j++) {
      // calculate target node
      target = {
        x: xscale(j),
        y: yscale(j)
      };

      local.push(target);
      bundle.nodes.push(target);

      bundle.links.push({
        source: source,
        target: target
      });

      source = target;
    }

    local.push(d.target);
    local.originId = d.ORIGIN_AIRPORT_ID;
    local.destId = d.DEST_AIRPORT_ID;
    local.avgDepDelay = d.ROUTE_AVG_DEP_DELAY;
    local.expectedDepDelay = d.ROUTE_EXPECTED_DEP_DELAY;

    // add last link to target node
    bundle.links.push({
      source: target,
      target: d.target
    });

    bundle.paths.push(local);
  });

  return bundle;
}


// calculates the distance between two nodes
// sqrt( (x2 - x1)^2 + (y2 - y1)^2 )
function distance(source, target) {
  const dx2 = Math.pow(target.x - source.x, 2);
  const dy2 = Math.pow(target.y - source.y, 2);

  return Math.sqrt(dx2 + dy2);
}


// Format a readable airport label for search/dropdowns
function formatAirportLabel(airport) {
  return `${airport.ORIGIN_CITY_NAME} — ${airport.ORIGIN_AIRPORT_NAME}`;
}

// Dijkstra's algorithm to find the route minimizing total average departure delay
function findMinDelayRoute(startId, endId, adjacency) {
  const dist = new Map();
  const prev = new Map();
  const visited = new Set();

  dist.set(startId, 0);

  while (true) {
    let u = null;
    let best = Infinity;
    for (const [nodeId, d] of dist.entries()) {
      if (!visited.has(nodeId) && d < best) {
        best = d;
        u = nodeId;
      }
    }

    if (u === null || u === endId) break;
    visited.add(u);

    const neighbors = adjacency.get(u) || [];
    const stopPenalty = u === startId ? 0 : 15;
    for (const edge of neighbors) {
      if (visited.has(edge.destId)) continue;
      // Non-negative leg delay + 15 min connection penalty per layover
      // so the algorithm avoids unrealistic multi-stop zigzags.
      const weight = Math.max(0, edge.delay) + stopPenalty + 0.001;
      const alt = best + weight;
      if (alt < (dist.get(edge.destId) ?? Infinity)) {
        dist.set(edge.destId, alt);
        prev.set(edge.destId, { from: u, edge });
      }
    }
  }

  if (!prev.has(endId)) return null;

  const nodeIds = [endId];
  const edges = [];
  let curr = endId;
  while (curr !== startId) {
    const step = prev.get(curr);
    edges.unshift(step.edge);
    nodeIds.unshift(step.from);
    curr = step.from;
  }

  return { nodeIds, edges };
}

// Wire up source/destination inputs and highlight the minimum-delay route on the map
function setupRouteFinder(airports, flights, airportById, flightPathByKey) {
  const sourceInput = document.getElementById("source-airport");
  const destInput = document.getElementById("dest-airport");
  const datalist = document.getElementById("airport-options");
  const findBtn = document.getElementById("find-route-btn");
  const clearBtn = document.getElementById("clear-route-btn");
  const summaryEl = document.getElementById("route-summary");

  if (!sourceInput || !destInput || !datalist) return;

  // Populate searchable airport list sorted alphabetically by city
  const sortedAirports = [...airports].sort((a, b) =>
    formatAirportLabel(a).localeCompare(formatAirportLabel(b))
  );
  const airportByLabel = new Map();

  sortedAirports.forEach(a => {
    const label = formatAirportLabel(a);
    airportByLabel.set(label.toLowerCase(), a);
    const opt = document.createElement("option");
    opt.value = label;
    datalist.appendChild(opt);
  });

  // Build directed adjacency list and direct-flight lookup
  const adjacency = new Map();
  const directLookup = new Map();
  flights.forEach(f => {
    if (!f.source || !f.target) return;
    if (!adjacency.has(f.ORIGIN_AIRPORT_ID)) {
      adjacency.set(f.ORIGIN_AIRPORT_ID, []);
    }
    const edge = {
      originId: f.ORIGIN_AIRPORT_ID,
      destId: f.DEST_AIRPORT_ID,
      delay: f.ROUTE_AVG_DEP_DELAY
    };
    adjacency.get(f.ORIGIN_AIRPORT_ID).push(edge);
    directLookup.set(`${f.ORIGIN_AIRPORT_ID}->${f.DEST_AIRPORT_ID}`, edge);
  });

  function resolveAirport(rawValue) {
    const query = rawValue.trim().toLowerCase();
    if (!query) return null;
    if (airportByLabel.has(query)) return airportByLabel.get(query);
    return sortedAirports.find(a =>
      formatAirportLabel(a).toLowerCase().includes(query)
    ) || null;
  }

  function clearRoute() {
    g.flights.selectAll("path.flight.route-highlight")
      .classed("route-highlight", false);
    g.airports.selectAll("circle.airport.route-node")
      .classed("route-node", false);
    g.routeLabels.selectAll("*").remove();
    summaryEl.hidden = true;
    summaryEl.classList.remove("error");
    summaryEl.innerHTML = "";
  }

  function showError(msg) {
    clearRoute();
    summaryEl.hidden = false;
    summaryEl.classList.add("error");
    summaryEl.textContent = msg;
  }

  function runRouteSearch() {
    const source = resolveAirport(sourceInput.value);
    const dest = resolveAirport(destInput.value);

    if (!source || !dest) {
      showError("Please select valid source and destination airports from the list.");
      return;
    }
    if (source.ORIGIN_AIRPORT_ID === dest.ORIGIN_AIRPORT_ID) {
      showError("Source and destination airports must be different.");
      return;
    }

    // Snap inputs to canonical labels if matched partially
    sourceInput.value = formatAirportLabel(source);
    destInput.value = formatAirportLabel(dest);

    const result = findMinDelayRoute(
      source.ORIGIN_AIRPORT_ID,
      dest.ORIGIN_AIRPORT_ID,
      adjacency
    );

    if (!result) {
      showError(`No route found between ${source.ORIGIN_CITY_NAME} and ${dest.ORIGIN_CITY_NAME}.`);
      return;
    }

    clearRoute();

    // Highlight route segments
    result.edges.forEach(edge => {
      const pathEl = flightPathByKey.get(`${edge.originId}->${edge.destId}`);
      if (pathEl) {
        d3.select(pathEl)
          .classed("route-highlight", true)
          .raise();
      }
    });

    // Highlight route airports and add map labels
    const routeNodes = result.nodeIds.map(nid => airportById.get(nid));
    routeNodes.forEach((node, idx) => {
      if (!node) return;
      d3.select(node.bubble)
        .classed("route-node", true)
        .raise();

      const tag = idx === 0
        ? `Origin: ${node.ORIGIN_CITY_NAME}`
        : idx === routeNodes.length - 1
          ? `Dest: ${node.ORIGIN_CITY_NAME}`
          : `Stop ${idx}: ${node.ORIGIN_CITY_NAME}`;

      g.routeLabels.append("text")
        .attr("class", "route-label")
        .attr("x", node.x + 10)
        .attr("y", node.y - 10)
        .text(tag);
    });

    // Build summary text
    const totalDelay = result.edges.reduce((sum, e) => sum + Math.max(0, e.delay), 0);
    const legDescriptions = result.edges.map(e => {
      const fromCity = airportById.get(e.originId).ORIGIN_CITY_NAME;
      const toCity = airportById.get(e.destId).ORIGIN_CITY_NAME;
      return `${fromCity} → ${toCity} (${d3.format(".1f")(e.delay)} min)`;
    });

    const stops = result.edges.length - 1;
    const stopLabel = stops === 0 ? "Direct flight" : stops === 1 ? "1 stop" : `${stops} stops`;

    let comparisonNote = "";
    const directEdge = directLookup.get(`${source.ORIGIN_AIRPORT_ID}->${dest.ORIGIN_AIRPORT_ID}`);
    if (stops > 0 && directEdge) {
      const saved = Math.max(0, directEdge.delay) - totalDelay;
      comparisonNote = ` · Direct flight averages ${d3.format(".1f")(directEdge.delay)} min (saves ${d3.format(".1f")(saved)} min)`;
    } else if (stops > 0) {
      comparisonNote = " · No direct flight in dataset";
    }

    summaryEl.hidden = false;
    summaryEl.classList.remove("error");
    summaryEl.innerHTML = `
      <strong>Minimum-Delay Route (${stopLabel}, Total Avg Delay: ${d3.format(".1f")(totalDelay)} min)${comparisonNote}</strong><br>
      ${legDescriptions.join(" &nbsp;|&nbsp; ")}
    `;
  }

  findBtn.addEventListener("click", runRouteSearch);
  clearBtn.addEventListener("click", () => {
    sourceInput.value = "";
    destInput.value = "";
    clearRoute();
  });

  [sourceInput, destInput].forEach(input => {
    input.addEventListener("keydown", e => {
      if (e.key === "Enter") {
        e.preventDefault();
        runRouteSearch();
      }
    });
  });
}
