let nextTestStartTime;
let latestResults;
let sortedResults;
let currentSortKey;
let currentSortAsc;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main(period) {
	while (true) {
		// Fetch the and update results
		await updateResults(period);

		// Fetch and display the time of the next test
		nextTestStartTime = await fetchNext();
		if (!nextTestStartTime || isNaN(nextTestStartTime.getTime())) {
			// Retry in 15 seconds if the fetch failed
			console.log(
				new Date().toLocaleTimeString(),
				"Failed to fetch next test time; retrying in 15s",
			);

			await sleep(15000);
			continue;
		}

		document.getElementById("next-test-time-text").innerText =
			`Next speedtest: ${nextTestStartTime.toLocaleString()}`;

		// Calculate time to next test finishing
		const testDuration = 70000;
		let timeUntilTestFinish = nextTestStartTime.getTime() - Date.now() + testDuration;

		// Ensure time is not greater than integer limit,
		// otherwise it gets set to 0
		const maxWaitTime = 2_147_483_647; // ~24.8 days
		if (timeUntilTestFinish > maxWaitTime) {
			timeUntilTestFinish = maxWaitTime;
		}

		if (timeUntilTestFinish <= 0) {
			// If the test has already finished, check in 10s
			console.log(
				new Date().toLocaleTimeString(),
				"Test finished; checking for next test in 10s",
			);
			timeUntilTestFinish = 10000;
		} else {
			console.log(
				new Date().toLocaleTimeString(),
				`Checking for test result in ${(timeUntilTestFinish / 1000).toFixed(0)}s`,
			);
		}

		await sleep(timeUntilTestFinish);
	}
}

async function updateResults(period) {
	latestResults = await fetchResults(period);
	if (!latestResults) {
		return;
	}

	console.log("Fetched results");
	updateCharts(latestResults, document.getElementById("chart-scale-select").value);
	console.log("Updated charts");

	if (currentSortKey) {
		sortedResults = sortResults(latestResults, currentSortKey, currentSortAsc);
	} else {
		sortedResults = latestResults;
	}

	updateTable(
		sortedResults,
		Number(document.querySelector("#results-table-pages > a.page-link.active")?.innerText) || 1,
		Number(document.getElementById("results-per-page-select").value),
	);
	console.log("Updated table");
}

function updateCharts(results, scale) {
	// Convert bytes to megabytes.
	//
	// Results are copied to avoid modifying the cached
	// results each time the charts are updated.
	const processedResults = results.map((r) => ({
		...r,
		bytes_sent: Number((r.bytes_sent / (1024 * 1024)).toFixed(3)),
		bytes_received: Number((r.bytes_received / (1024 * 1024)).toFixed(3)),
	}));

	// Draw the charts
	const chartConfigs = [
		{
			id: "download-speed",
			key: "download",
			label: "Download Speed (Mbps)",
			color: "rgb(75, 192, 192)",
		},
		{
			id: "upload-speed",
			key: "upload",
			label: "Upload Speed (Mbps)",
			color: "rgb(54, 162, 235)",
		},
		{
			id: "bytes-sent",
			key: "bytes_sent",
			label: "Megabytes Sent",
			color: "rgb(255, 99, 132)",
		},
		{
			id: "bytes-received",
			key: "bytes_received",
			label: "Megabytes Received",
			color: "rgb(255, 159, 64)",
		},
		{
			id: "jitter",
			key: "jitter",
			label: "Jitter (ms)",
			color: "rgb(153, 102, 255)",
		},
		{
			id: "ping",
			key: "ping",
			label: "Ping (ms)",
			color: "rgb(255, 205, 86)",
		},
	];

	drawCharts(chartConfigs, processedResults, scale);
}

function drawCharts(chartConfigs, results, scale) {
	const labels = results.map((item) => new Date(item.timestamp));

	chartConfigs.forEach((config) => {
		let data;
		if (scale === "equal") {
			data = results.map((item) => item[config.key]);
		} else {
			data = results.map((item) => ({
				x: new Date(item.timestamp).getTime(),
				y: item[config.key],
			}));
		}
		drawChart(config.id, labels, config, data, scale);
	});
}

function drawChart(canvasID, labels, config, data, scale) {
	const canvas = document.getElementById(canvasID);
	if (!canvas) return;

	const existingChart = Chart.getChart(canvas);
	if (existingChart) {
		existingChart.destroy();
	}

	const options = {
		responsive: true,
		maintainAspectRatio: false,
		scales: {
			x: {
				ticks: {
					// Format the X-axis labels to show only time
					callback: function (val) {
						const timestamp = this.getLabelForValue(val);
						return new Date(timestamp).toLocaleTimeString();
					},
				},
			},
			y: {
				beginAtZero: true,
			},
		},
		plugins: {
			tooltip: {
				callbacks: {
					// Format the hover tooltip to show both date and time
					title: function (context) {
						const timestamp = context[0].label;
						return new Date(timestamp).toLocaleString();
					},
				},
			},
		},
	};

	// Adjust options for time-based scaling
	if (scale === "time-based") {
		options.scales.x.type = "linear";
		options.scales.x.ticks.callback = function (val) {
			return new Date(val).toLocaleTimeString();
		};
		options.plugins.tooltip.callbacks.title = function (context) {
			const timestamp = context[0].parsed.x;
			return new Date(timestamp).toLocaleString();
		};
	}

	return new Chart(canvas, {
		type: "line",
		data: {
			labels: labels,
			datasets: [
				{
					label: config.label,
					data: data,
					borderColor: config.color,
					backgroundColor: config.color,
					tension: 0.2,
				},
			],
		},
		options: options,
	});
}

function updateTable(results, currentPage, resultsPerPage) {
	const table = document.getElementById("results-table").getElementsByTagName("tbody")[0];
	table.innerHTML = "";

	const keys = [
		"timestamp",
		"download",
		"upload",
		"bytes_sent",
		"bytes_received",
		"ping",
		"jitter",
		"server_name",
	];

	const processedResults = results.map((r) => ({
		...r,
		bytes_sent: Number((r.bytes_sent / (1024 * 1024)).toFixed(3)),
		bytes_received: Number((r.bytes_received / (1024 * 1024)).toFixed(3)),
	}));

	updatePageInfo(processedResults, currentPage, resultsPerPage);
	const pagedResults = pageResults(processedResults, currentPage, resultsPerPage);

	// Create a row for each result
	for (const result of pagedResults) {
		const row = table.insertRow();

		for (const key of keys) {
			const cell = row.insertCell();

			cell.innerText = result[key];
		}
	}
}

function sortResults(results, key, isAscending) {
	// Sort the rows
	return results.toSorted((resA, resB) => {
		const valA = resA[key];
		const valB = resB[key];

		let comparison = 0;
		if (typeof valA === "number" && typeof valB === "number") {
			comparison = valA - valB;
		} else {
			const dateA = Date.parse(valA);
			const dateB = Date.parse(valB);

			if (!isNaN(dateA) && !isNaN(dateB)) {
				comparison = dateA - dateB;
			} else {
				comparison = String(valA).localeCompare(String(valB));
			}
		}

		return isAscending ? comparison : -comparison;
	});
}

function updatePageInfo(results, currentPage, resultsPerPage) {
	// Visible pages
	const startIndex = resultsPerPage * (currentPage - 1);
	document.getElementById("results-table-pagination-info").innerText =
		`Showing results ${startIndex}-${Math.min(startIndex + resultsPerPage, results.length)} of ${results.length}`;

	// Page buttons
	const totalPages = Math.ceil(results.length / resultsPerPage);
	let pageLinks = document.getElementById("results-table-pages");
	pageLinks.innerHTML = "";

	if (totalPages <= 1) return;

	const maxVisiblePages = 5;
	const siblingCount = 1;
	let pagesToShow = [];

	if (totalPages <= maxVisiblePages) {
		// Show all pages if total is small
		for (let i = 1; i <= totalPages; i++) {
			pagesToShow.push(i);
		}
	} else {
		// Always show first page, last page, current page, and neighbors
		pagesToShow.push(1);

		let start = Math.max(2, currentPage - siblingCount);
		let end = Math.min(totalPages - siblingCount, currentPage + siblingCount);

		if (start > 2) {
			pagesToShow.push("...");
		}

		for (let i = start; i <= end; i++) {
			pagesToShow.push(i);
		}

		if (end < totalPages - 1) {
			pagesToShow.push("...");
		}

		pagesToShow.push(totalPages);
	}

	pagesToShow.forEach((p) => {
		if (p === "...") {
			const span = document.createElement("span");
			span.innerText = "...";
			span.className = "pagination-ellipsis";
			pageLinks.appendChild(span);
		} else {
			const link = document.createElement("a");

			link.href = "#";
			link.classList.add("page-link");
			link.innerText = p;
			if (p === currentPage) {
				link.classList.add("active");
			}

			pageLinks.appendChild(link);
		}
	});
}

function pageResults(results, currentPage, resultsPerPage) {
	const startIndex = resultsPerPage * (currentPage - 1);
	return results.slice(startIndex, startIndex + resultsPerPage);
}

async function fetchResults(period) {
	try {
		const response = await fetch(`/api/results?period=${period}`);

		if (!response.ok) {
			throw new Error("Failed to fetch results");
		}

		const results = await response.json();
		return results;
	} catch (err) {
		console.error("Error fetching data:", err.message);
		return null;
	}
}

async function fetchNext() {
	try {
		const response = await fetch("/api/next");

		if (!response.ok) {
			throw new Error("Failed to fetch next test time");
		}

		const next = await response.text();
		return new Date(next);
	} catch (err) {
		console.error("Error fetching next test time:", err.message);
		return null;
	}
}

const dataDisplay = localStorage.getItem("dataDisplay") || "charts";
const resultsPeriod = localStorage.getItem("resultsPeriod") || "24h";
const resultsPerPage = localStorage.getItem("resultsPerPage") || "25";
const chartScale = localStorage.getItem("chartScale") || "equal";

main(resultsPeriod, chartScale);

document.getElementById("data-display-select").value = dataDisplay;
document.body.dataset.display = dataDisplay;

document.getElementById("data-display-select").addEventListener("change", async (event) => {
	const display = event.target.value;
	localStorage.setItem("dataDisplay", display);

	document.body.dataset.display = display;
});

document.getElementById("results-period-select").value = resultsPeriod;
document.getElementById("results-period-select").addEventListener("change", async (event) => {
	const period = event.target.value;
	localStorage.setItem("resultsPeriod", period);

	await updateResults(period);
});

document.getElementById("results-per-page-select").value = resultsPerPage;
document.getElementById("results-per-page-select").addEventListener("change", (event) => {
	const resultsPerPage = event.target.value;
	localStorage.setItem("resultsPerPage", resultsPerPage);

	updateTable(sortedResults, 1, resultsPerPage);
});

document.getElementById("chart-scale-select").value = chartScale;
document.getElementById("chart-scale-select").addEventListener("change", async (event) => {
	const scale = event.target.value;
	localStorage.setItem("chartScale", scale);

	updateCharts(latestResults, scale);
	console.log("Updated charts");
});

document.getElementById("chart-grid").addEventListener("dblclick", (event) => {
	event.preventDefault();

	const target = event.target.closest(".chart-card");
	if (!target) return;

	// Maximise the chart and dim the background
	// TODO: Change this to a dedicated button/link
	document.getElementById("chart-maximised-dimmer").classList.add("dim");
	target.classList.add("maximised");
});

document.getElementById("results-table").addEventListener("click", (event) => {
	const th = event.target.closest("th");
	if (!th) return;

	// Get sort direction
	currentSortAsc = th.dataset.order !== "asc";

	// Reset arrows and state
	Array.from(document.getElementById("results-table").tHead.rows[0].cells).forEach((th) => {
		delete th.dataset.order;
		th.innerHTML = th.innerHTML.replace(/ [▲▼↕]/, " ↕");
	});

	// Set the new direction
	th.dataset.order = currentSortAsc ? "asc" : "desc";
	th.innerHTML = th.innerHTML.replace(" ↕", currentSortAsc ? " ▲" : " ▼");

	// Sort results then update the table
	currentSortKey = th.dataset.key;
	sortedResults = sortResults(latestResults, currentSortKey, currentSortAsc);

	updateTable(
		sortedResults,
		Number(document.querySelector("#results-table-pages > a.page-link.active")?.innerText) || 1,
		Number(document.getElementById("results-per-page-select").value),
	);
});

document.getElementById("results-table-pages").addEventListener("click", (event) => {
	const link = event.target.closest("a.page-link");
	if (!link) return;

	updateTable(
		sortedResults,
		Number(link.innerText),
		Number(document.getElementById("results-per-page-select").value),
	);
});

document.getElementById("chart-maximised-dimmer").addEventListener("click", () => {
	// Hide maximised cards and the dimmer
	hideMaximisedCharts();
});

document.addEventListener("keydown", (event) => {
	if (event.key === "Escape") {
		hideMaximisedCharts();
	}
});

document.body.dataset.theme = localStorage.getItem("theme") || "";
updateThemeLinkText(document.body.dataset.theme);

document.getElementById("change-theme-link").addEventListener("click", (event) => {
	event.preventDefault();

	// Rotate through the theme settings
	switch (document.body.dataset.theme) {
		case "":
			document.body.dataset.theme = "light";
			break;
		case "light":
			document.body.dataset.theme = "dark";
			break;
		case "dark":
			document.body.dataset.theme = "";
			break;
	}

	const theme = document.body.dataset.theme;
	localStorage.setItem("theme", theme);
	updateThemeLinkText(theme);
});

function hideMaximisedCharts() {
	for (const chart of document.getElementsByClassName("chart-card maximised")) {
		chart.classList.remove("maximised");
	}

	document.getElementById("chart-maximised-dimmer").classList.remove("dim");
}

function updateThemeLinkText(theme) {
	switch (theme) {
		case "":
			document.getElementById("change-theme-link").innerText = "Auto";
			break;
		case "light":
			document.getElementById("change-theme-link").innerText = "Light";
			break;
		case "dark":
			document.getElementById("change-theme-link").innerText = "Dark";
			break;
	}
}
