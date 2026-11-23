// Données réelles du voyage : ville, météo, taux de change, jours fériés, hébergements et restaurants.
// Ce fichier ne modifie pas script.js : il s'exécute après lui, quand le formulaire est envoyé.
// Toutes les API utilisées sont gratuites et sans clé.
"use strict";

/* ===== 1. Réglages ===== */

// Monnaie locale des destinations les plus courantes (code pays -> code devise)
const MONNAIES = {
    FR: "EUR", ES: "EUR", IT: "EUR", DE: "EUR", BE: "EUR", PT: "EUR", NL: "EUR", GR: "EUR",
    MA: "MAD", DZ: "DZD", TN: "TND", EG: "EGP", SN: "XOF", CI: "XOF", CM: "XAF", CG: "XAF",
    GB: "GBP", CH: "CHF", US: "USD", CA: "CAD", TR: "TRY", AE: "AED", JP: "JPY", CN: "CNY", BR: "BRL"
};

const UN_JOUR = 24 * 60 * 60 * 1000;

/* ===== 2. Petites fonctions utiles ===== */

// Ajoute des jours à une date "2027-05-05" et renvoie une date au même format
function ajouterJours(dateIso, nombre) {
    const date = new Date(dateIso + "T00:00:00Z");
    return new Date(date.getTime() + nombre * UN_JOUR).toISOString().slice(0, 10);
}

// Crée l'image du drapeau d'un pays (flagcdn.com, gratuit) à partir de son code, ex. "FR"
function drapeau(codePays) {
    const image = document.createElement("img");
    image.src = "https://flagcdn.com/h24/" + codePays.toLowerCase() + ".png";
    image.alt = "";
    image.className = "drapeau";
    return image;
}

// Appelle une API et renvoie sa réponse en JSON ; lance une erreur si le serveur refuse
async function lireJson(url) {
    const reponse = await fetch(url);
    if (!reponse.ok) {
        throw new Error("Réponse " + reponse.status);
    }
    return reponse.json();
}

// Écrit un message dans un bloc (texte seulement, jamais de HTML venant d'une API)
function ecrire(id, texte) {
    document.getElementById(id).textContent = texte;
}

/* ===== 3. Les appels aux API ===== */

// Open-Meteo Geocoding : nom de ville -> coordonnées et pays
async function trouverVille(nom) {
    const donnees = await lireJson(
        "https://geocoding-api.open-meteo.com/v1/search?count=1&language=fr&name=" + encodeURIComponent(nom)
    );
    if (!donnees.results || donnees.results.length === 0) {
        throw new Error("Ville introuvable");
    }
    return donnees.results[0];
}

// Open-Meteo : prévisions si le départ est dans moins de 16 jours, sinon la même période l'an dernier
async function chargerMeteo(ville, debut, fin) {
    const aujourdhui = new Date().toISOString().slice(0, 10);
    const procheDepart = debut <= ajouterJours(aujourdhui, 15);

    let adresse = "https://api.open-meteo.com/v1/forecast";
    let du = debut;
    let au = fin < ajouterJours(aujourdhui, 15) ? fin : ajouterJours(aujourdhui, 15);
    if (!procheDepart) {
        adresse = "https://archive-api.open-meteo.com/v1/archive";
        du = ajouterJours(debut, -365);
        au = ajouterJours(fin, -365);
    }

    const donnees = await lireJson(adresse +
        "?latitude=" + ville.latitude + "&longitude=" + ville.longitude +
        "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto" +
        "&start_date=" + du + "&end_date=" + au);

    return { jours: donnees.daily, prevision: procheDepart };
}

// ExchangeRate-API : taux du jour entre la devise du budget et la monnaie locale
async function chargerTaux(deviseBudget, deviseLocale) {
    const donnees = await lireJson("https://open.er-api.com/v6/latest/" + deviseBudget);
    return { taux: donnees.rates[deviseLocale], date: donnees.time_last_update_utc };
}

// Nager.Date : jours fériés du pays pendant le séjour
async function chargerFeries(codePays, debut, fin) {
    const annees = [debut.slice(0, 4), fin.slice(0, 4)].filter(function (annee, i, liste) {
        return liste.indexOf(annee) === i; // une seule fois chaque année
    });
    let feries = [];
    for (const annee of annees) {
        const liste = await lireJson("https://date.nager.at/api/v3/PublicHolidays/" + annee + "/" + codePays);
        feries = feries.concat(liste);
    }
    return feries.filter(function (jour) {
        return jour.date >= debut && jour.date <= fin;
    });
}

// Photon (données OpenStreetMap) : lieux réels autour du centre-ville
async function chercherLieux(ville, recherche, filtres) {
    const d = 0.02; // environ 2 km autour du centre
    const zone = [ville.longitude - d, ville.latitude - d, ville.longitude + d, ville.latitude + d].join(",");
    const donnees = await lireJson("https://photon.komoot.io/api/?limit=15&lang=fr" +
        "&q=" + recherche + "&bbox=" + zone + filtres);
    return donnees.features.filter(function (lieu) {
        return lieu.properties.name; // on garde les lieux qui ont un nom
    });
}

// Mots qui signalent un lieu à visiter, et mots qui signalent un article sans intérêt touristique
const A_VOIR = /musée|monument|palais|mosquée|cathédrale|basilique|église|chapelle|jardin|parc|place |médersa|tour |pont |château|marché|souk|patrimoine|temple|fontaine|opéra|théâtre|plage|médina|kasbah|bab |porte |tombeau|mausolée|minaret/i;
const A_ECARTER = /attentat|attaque|siège|diocèse|préfecture|détruit|anniversaire|incendie|bataille|stade|gare|hôpital|école|lycée|université|ministère|ambassade/i;

// Wikipédia : les lieux connus autour de la ville (monuments, musées, places), avec une photo
async function chargerActivites(ville) {
    const donnees = await lireJson("https://fr.wikipedia.org/w/api.php?action=query&format=json&origin=*" +
        "&generator=geosearch&ggsradius=10000&ggslimit=50" +
        "&ggscoord=" + ville.latitude + "%7C" + ville.longitude +
        "&prop=pageimages%7Cdescription&piprop=thumbnail&pithumbsize=400&pilimit=50");
    const pages = Object.values(donnees.query ? donnees.query.pages : {});
    return pages
        .filter(function (page) {
            const texte = page.title + " " + (page.description || "") + " ";
            return page.thumbnail && A_VOIR.test(texte) && !A_ECARTER.test(texte); // avec photo et touristique
        })
        .sort(function (a, b) { return a.index - b.index; }) // du plus proche au plus loin
        .slice(0, 6);
}

/* ===== 4. L'affichage ===== */

function afficherPays(ville, deviseLocale) {
    const titre = document.getElementById("info-ville");
    titre.textContent = ville.name + ", " + ville.country;
    titre.prepend(drapeau(ville.country_code));
    ecrire("info-monnaie", deviseLocale ? "Monnaie locale : " + deviseLocale : "Monnaie locale : non connue de TravelSim");
}

function afficherMeteo(meteo) {
    const liste = document.getElementById("info-meteo");
    liste.innerHTML = "";
    const j = meteo.jours;

    j.time.slice(0, 7).forEach(function (date, i) {
        const li = document.createElement("li");
        const pluie = j.precipitation_sum[i] > 1;
        const icone = document.createElement("i");
        icone.className = "fa-solid " + (pluie ? "fa-cloud-rain" : "fa-sun");
        const texte = document.createElement("span");
        texte.textContent = formaterDate(date).slice(0, 5) + " · " +
            Math.round(j.temperature_2m_max[i]) + "° / " + Math.round(j.temperature_2m_min[i]) + "°";
        li.append(icone, texte);
        liste.appendChild(li);
    });

    // La valise se déduit de la météo
    const valise = ["Chargeur", "Pièce d'identité"];
    if (Math.max(...j.precipitation_sum) > 1) valise.push("Parapluie");
    if (Math.min(...j.temperature_2m_min) < 12) valise.push("Veste chaude");
    if (Math.max(...j.temperature_2m_max) > 26) valise.push("Crème solaire");
    ecrire("info-valise", "Valise conseillée : " + valise.join(", "));
    ecrire("info-meteo-source", meteo.prevision
        ? "Prévisions Open-Meteo."
        : "Départ dans plus de 16 jours : météo de la même semaine l'an dernier (Open-Meteo).");
}

function afficherTaux(sim, deviseLocale, change) {
    if (!deviseLocale || deviseLocale === sim.devise) {
        ecrire("info-taux", "Pas de change : vous payez dans la même monnaie.");
        return;
    }
    const surPlace = sim.total * change.taux;
    ecrire("info-taux", formaterMontant(sim.total, sim.devise) + " ≈ " + formaterMontant(surPlace, deviseLocale) +
        " sur place (taux du " + new Date(change.date).toLocaleDateString("fr-FR") + ").");
}

function afficherFeries(feries) {
    const liste = document.getElementById("info-feries");
    liste.innerHTML = "";
    if (feries.length === 0) {
        ecrire("info-feries-message", "Aucun jour férié pendant votre séjour.");
        return;
    }
    ecrire("info-feries-message", "Attention : banques, administrations et certains commerces peuvent être fermés.");
    feries.forEach(function (jour) {
        const li = document.createElement("li");
        li.textContent = formaterDate(jour.date) + " : " + jour.localName;
        liste.appendChild(li);
    });
}

// La carte Leaflet est créée une seule fois, puis on remplace ses marqueurs
let carte = null;
let calqueLieux = null;

// Crée un bouton-lien qui s'ouvre dans un nouvel onglet
function creerBouton(texte, adresse) {
    const lien = document.createElement("a");
    lien.className = "fiche-bouton";
    lien.href = adresse;
    lien.target = "_blank";
    lien.rel = "noopener";
    lien.textContent = texte;
    return lien;
}

// La fiche d'un lieu sur la carte : son nom, son adresse et des liens vers ses photos et ses prix.
// Les photos et les prix ne sont pas dans les données gratuites : on renvoie vers Google Maps et Booking.
function creerFiche(lieu, ville, estHebergement) {
    const p = lieu.properties;
    const recherche = encodeURIComponent(p.name + ", " + ville.name);
    const fiche = document.createElement("div");
    fiche.className = "fiche-lieu";

    const nom = document.createElement("strong");
    nom.textContent = p.name;
    const adresse = document.createElement("span");
    adresse.textContent = [p.housenumber, p.street].filter(Boolean).join(" ") || (estHebergement ? "Hébergement" : "Restaurant");
    fiche.append(nom, adresse,
        creerBouton("Photos et avis (Google Maps)", "https://www.google.com/maps/search/?api=1&query=" + recherche));
    if (estHebergement) {
        fiche.append(creerBouton("Prix des chambres (Booking)", "https://www.booking.com/searchresults.fr.html?ss=" + recherche));
    }
    return fiche;
}

// Au premier clic, on demande à OpenStreetMap si le lieu a un site officiel ; si oui, on ajoute le bouton
async function ajouterSiteOfficiel(lieu, fiche) {
    if (fiche.dataset.verifie) return; // déjà fait
    fiche.dataset.verifie = "oui";
    const p = lieu.properties;
    const type = { N: "node", W: "way", R: "relation" }[p.osm_type];
    try {
        const donnees = await lireJson("https://api.openstreetmap.org/api/0.6/" + type + "/" + p.osm_id + ".json");
        const tags = donnees.elements[0].tags || {};
        const site = tags.website || tags["contact:website"];
        if (site && site.startsWith("http")) {
            fiche.append(creerBouton("Site officiel", site));
        }
    } catch (erreur) {
        // pas de site trouvé : les deux autres boutons suffisent
    }
}

function afficherCarte(ville, hebergements, restaurants) {
    if (!carte) {
        carte = L.map("carte");
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 19,
            attribution: "© OpenStreetMap"
        }).addTo(carte);
        calqueLieux = L.layerGroup().addTo(carte);
    }
    carte.setView([ville.latitude, ville.longitude], 14);
    calqueLieux.clearLayers();

    const ajouter = function (lieu, couleur, estHebergement) {
        const [lon, lat] = lieu.geometry.coordinates;
        const fiche = creerFiche(lieu, ville, estHebergement);
        L.circleMarker([lat, lon], { radius: 8, color: couleur, fillOpacity: 0.85 })
            .bindTooltip(lieu.properties.name)      // le nom apparaît au survol de la souris
            .bindPopup(fiche)                       // la fiche s'ouvre au clic
            .on("popupopen", function () { ajouterSiteOfficiel(lieu, fiche); })
            .addTo(calqueLieux);
    };
    hebergements.forEach(function (lieu) { ajouter(lieu, "#2563EB", true); });
    restaurants.forEach(function (lieu) { ajouter(lieu, "#10B981", false); });

    ecrire("info-lieux", hebergements.length + " hébergements (bleu) et " + restaurants.length +
        " restaurants (vert) près du centre. Survolez un point pour son nom, cliquez pour ses photos et ses prix.");
    setTimeout(function () { carte.invalidateSize(); }, 200); // la carte était cachée : on recalcule sa taille
}

function afficherActivites(lieux) {
    const grille = document.getElementById("info-activites");
    grille.innerHTML = "";
    if (lieux.length === 0) {
        ecrire("info-activites-message", "Aucun lieu avec photo trouvé autour de cette ville.");
        return;
    }
    ecrire("info-activites-message", "Lieux à voir trouvés sur Wikipédia. Cliquez pour lire l'article.");
    lieux.forEach(function (lieu) {
        const carteLieu = document.createElement("a");
        carteLieu.className = "activite";
        carteLieu.href = "https://fr.wikipedia.org/?curid=" + lieu.pageid;
        carteLieu.target = "_blank";
        carteLieu.rel = "noopener";

        const image = document.createElement("img");
        image.src = lieu.thumbnail.source;
        image.alt = lieu.title;
        image.loading = "lazy";

        const nom = document.createElement("strong");
        nom.textContent = lieu.title;
        const detail = document.createElement("span");
        detail.textContent = lieu.description || "";

        carteLieu.append(image, nom, detail);
        grille.appendChild(carteLieu);
    });
}

/* ===== 5. Le chef d'orchestre ===== */
async function chargerDonneesReelles(sim) {
    const section = document.getElementById("infos-voyage");
    section.hidden = false;
    ecrire("info-ville", "Recherche de " + sim.destination + "…");

    let ville;
    try {
        ville = await trouverVille(sim.destination);
    } catch (erreur) {
        ecrire("info-ville", "Ville introuvable : vérifiez l'orthographe de « " + sim.destination + " ».");
        return;
    }

    const debut = sim.date;
    const fin = ajouterJours(sim.date, sim.jours - 1);
    const deviseLocale = MONNAIES[ville.country_code];
    afficherPays(ville, deviseLocale);

    // Chaque bloc est indépendant : si une API ne répond pas, les autres s'affichent quand même
    chargerMeteo(ville, debut, fin)
        .then(afficherMeteo)
        .catch(function () { ecrire("info-valise", "Météo indisponible pour le moment."); });

    if (deviseLocale && deviseLocale !== sim.devise) {
        chargerTaux(sim.devise, deviseLocale)
            .then(function (change) { afficherTaux(sim, deviseLocale, change); })
            .catch(function () { ecrire("info-taux", "Taux de change indisponible pour le moment."); });
    } else {
        afficherTaux(sim, deviseLocale, null);
    }

    chargerFeries(ville.country_code, debut, fin)
        .then(afficherFeries)
        .catch(function () { ecrire("info-feries-message", "Jours fériés indisponibles pour ce pays."); });

    ecrire("info-activites-message", "Recherche des lieux à voir…");
    chargerActivites(ville)
        .then(afficherActivites)
        .catch(function () { ecrire("info-activites-message", "Lieux à voir indisponibles pour le moment."); });

    ecrire("info-lieux", "Recherche des hébergements et des restaurants…");
    Promise.all([
        chercherLieux(ville, "hotel", "&osm_tag=tourism:hotel&osm_tag=tourism:hostel&osm_tag=tourism:guest_house"),
        chercherLieux(ville, "restaurant", "&osm_tag=amenity:restaurant")
    ])
        .then(function (resultats) { afficherCarte(ville, resultats[0], resultats[1]); })
        .catch(function () { ecrire("info-lieux", "Carte indisponible pour le moment."); });
}

/* ===== 6. Branchement sur le formulaire de script.js ===== */

// script.js a déjà vérifié le formulaire et enregistré la simulation en tête de l'historique
formulaire.addEventListener("submit", function () {
    if (document.querySelector(".saisie.invalide")) {
        return; // formulaire invalide : rien à charger
    }
    const derniere = lireHistorique()[0];
    if (derniere) {
        chargerDonneesReelles(derniere);
    }
});
