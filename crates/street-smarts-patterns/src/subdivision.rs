//! `PatternOperator` trait and result types.
//!
//! ## Design: operators as trainable modules
//!
//! Every operator declares an associated `Params` type — a serializable,
//! bounded, vector-projectable parameter set. This gives:
//!
//! - **Tunable handles for the UI now**: sliders per parameter, with bounds.
//! - **A target for the future training loop**: a MoE router predicts an
//!   operator and a parameter vector; the parameter vector is projected
//!   back to the structured form via `Parameters::from_vector`.
//! - **A serialization boundary for the decision ledger**: parameter sets
//!   round-trip through JSON, so coalition arguments can cite the exact
//!   parameters that produced a specific proposal.
//!
//! We expose operators in TWO forms:
//! - `PatternOperator<P>` — the typed form, generic in its `Params`. Use
//!   directly in Rust code that knows which operator it's calling.
//! - `dyn DynOperator` — the type-erased form, takes/returns `serde_json::Value`
//!   for params. Use in registries, dispatchers, and the WASM boundary.
//!
//! Both shapes live side-by-side; each operator's `impl` block satisfies
//! both via a blanket bridge.

use crate::parameters::{ParamSpec, Parameters};
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;
use street_smarts_core::nir::{Neighborhood, Parcel, PatternField};
use street_smarts_core::opinion::SourceCitation;

/// The result of running a pattern operator: the new parcels, open space,
/// buildings, and/or streets produced, plus a per-feature trace.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Subdivision {
    /// New parcels that replace the subdivided source parcel(s).
    #[serde(default)]
    pub new_parcels: Vec<Parcel>,
    /// New open-space features (courtyards, plazas, sponge land).
    #[serde(default)]
    pub new_open_space: Vec<street_smarts_core::nir::OpenSpace>,
    /// New buildings. Operators at the parcel level (P95) leave this empty;
    /// the BuildingShape operator populates it.
    #[serde(default)]
    pub new_buildings: Vec<street_smarts_core::nir::Building>,
    /// New streets / path segments. The PathNetwork operator populates this. One
    /// with an existing street's id takes that street's place (P121 reshapes them).
    #[serde(default)]
    pub new_streets: Vec<street_smarts_core::nir::Street>,
    /// New activity nodes, replacing any with the same id (a real focal point -- fountain, marker,
    /// concentration of use). `p61_small_public_squares` populates this
    /// for P126 Something Roughly in the Middle; before that, no operator
    /// in this pipeline ever populated `Neighborhood.activity_nodes` at
    /// all.
    #[serde(default)]
    pub new_activity_nodes: Vec<street_smarts_core::nir::ActivityNode>,
    /// New boundaries (a real, meaningful edge -- a site perimeter, a
    /// jurisdictional line). `path_network` populates one real site-
    /// perimeter `Boundary` for P53 Main Gateways; before that, no
    /// operator in this pipeline ever populated `Neighborhood.boundaries`
    /// at all.
    #[serde(default)]
    pub new_boundaries: Vec<street_smarts_core::nir::Boundary>,
    /// New site-wide `PatternField`s (a real, sampleable potential over raw
    /// geometry -- see `PatternField`'s own doc, and `PATTERN_ORDERING_
    /// AUDIT.md` at the repo root for why this exists). `p29_density_rings`
    /// is the first real producer. Appended to `Neighborhood.pattern_fields`
    /// by `apply_subdivision`, never replaced -- unlike parcels/buildings/
    /// open space, a field has no id to key a "replace" on, and nothing in
    /// this pipeline runs the same field-producing operator twice on one
    /// neighborhood.
    #[serde(default)]
    pub new_fields: Vec<PatternField>,
    /// New trees (P171 Tree Places). Appended to `Neighborhood.trees` by
    /// `apply_subdivision`, never replaced.
    #[serde(default)]
    pub new_trees: Vec<street_smarts_core::nir::Tree>,
    /// New ground cover (P172 Garden Growing Wild). Appended to
    /// `Neighborhood.ground_cover` by `apply_subdivision`.
    #[serde(default)]
    pub new_ground_cover: Vec<street_smarts_core::nir::GroundCover>,
    /// New transit lines (P34 Interchange). Appended to
    /// `Neighborhood.transit` by `apply_subdivision`.
    #[serde(default)]
    pub new_transit: Vec<street_smarts_core::nir::TransitLine>,
    /// IDs of source parcels removed from the neighborhood when applying.
    #[serde(default)]
    pub replaced_parcel_ids: Vec<String>,
    /// IDs of existing open-space entities removed when applying (e.g. an
    /// oversized plaza being shrunk to comply with P61). Mirrors
    /// `replaced_parcel_ids` -- without this, an operator that needs to
    /// REPLACE an existing open space could only ever ADD alongside it.
    #[serde(default)]
    pub replaced_open_space_ids: Vec<String>,
    /// IDs of existing buildings removed when applying. Mirrors
    /// `replaced_parcel_ids`/`replaced_open_space_ids` -- lets an operator
    /// that refines buildings already on the neighborhood (e.g.
    /// `p221_natural_doors_and_windows` adding `openings`/`floors` to what
    /// P107 already shaped) REPLACE them in place instead of only ever
    /// being able to append duplicates.
    #[serde(default)]
    pub replaced_building_ids: Vec<String>,
    /// For a new entity id (a key here, matching an id in `new_parcels`/
    /// `new_open_space`/`new_buildings`), the source entity id(s) it was
    /// derived from -- either the `target` this operator ran on (P95: a
    /// new pad's source is the block it was built within) or, for an
    /// operator that merges several existing entities into one (P108:
    /// `p108_merged_N`'s sources are every pad clustered into it), the
    /// full list. Empty for operators that don't derive new entities from
    /// existing ones (most of them) -- this is deliberately narrow, not a
    /// general "everything's provenance" field.
    ///
    /// Exists so `street-smarts-ledger`'s `HistoryStore` can answer real
    /// lineage questions ("which block did this pad ultimately come
    /// from") by walking `Commit`s, instead of the alternative that was
    /// tried and rejected: parsing it back out of entity id NAMING
    /// CONVENTIONS after the fact, which breaks the moment an operator
    /// (P108) assigns a brand-new synthetic id that discards the
    /// convention entirely -- see `components.rs`'s own doc comment on
    /// why that approach was abandoned.
    #[serde(default)]
    pub entity_provenance: std::collections::BTreeMap<String, Vec<String>>,
    /// Human-readable narrative.
    pub trace: SubdivisionTrace,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubdivisionTrace {
    pub operator_name: String,
    pub operator_source: SourceCitation,
    pub headline: String,
    pub steps: Vec<String>,
    /// Echoes of the spec/coalition framing: what this auto-generated proposal
    /// is NOT.
    pub caveats: Vec<String>,
    pub seed: u64,
    /// The actual parameter values used. Coalition can cite these in ledger.
    pub params: JsonValue,
}

/// Typed operator protocol. Each operator has a concrete `Params` type.
pub trait PatternOperator {
    type Params: Parameters;

    fn name(&self) -> &'static str;
    fn source(&self) -> SourceCitation;
    /// One-line human-readable description.
    fn description(&self) -> &'static str;

    /// Schema for this operator's parameters — delegates to `Params::schema`
    /// by default but can be overridden if an operator wants to filter or
    /// reorder its public surface.
    fn parameter_schema(&self) -> Vec<ParamSpec> {
        Self::Params::schema()
    }

    /// Default parameter values.
    fn default_params(&self) -> Self::Params {
        Self::Params::defaults()
    }

    /// Run this operator with explicit parameters.
    fn apply(
        &self,
        nbhd: &Neighborhood,
        parcel_id: &str,
        params: &Self::Params,
        seed: u64,
    ) -> Result<Subdivision, String>;
}

/// Type-erased operator protocol. Implemented automatically for every
/// typed `PatternOperator` via the blanket impl below.
pub trait DynOperator: Send + Sync {
    fn name(&self) -> &'static str;
    fn source(&self) -> SourceCitation;
    fn description(&self) -> &'static str;
    fn parameter_schema(&self) -> Vec<ParamSpec>;
    fn default_params_json(&self) -> JsonValue;
    fn apply_json(
        &self,
        nbhd: &Neighborhood,
        parcel_id: &str,
        params_json: &JsonValue,
        seed: u64,
    ) -> Result<Subdivision, String>;
}

impl<T> DynOperator for T
where
    T: PatternOperator + Send + Sync,
{
    fn name(&self) -> &'static str { <T as PatternOperator>::name(self) }
    fn source(&self) -> SourceCitation { <T as PatternOperator>::source(self) }
    fn description(&self) -> &'static str { <T as PatternOperator>::description(self) }

    fn parameter_schema(&self) -> Vec<ParamSpec> {
        <T as PatternOperator>::parameter_schema(self)
    }

    fn default_params_json(&self) -> JsonValue {
        let p = <T as PatternOperator>::default_params(self);
        p.as_map()
    }

    fn apply_json(
        &self,
        nbhd: &Neighborhood,
        parcel_id: &str,
        params_json: &JsonValue,
        seed: u64,
    ) -> Result<Subdivision, String> {
        // Resolve params: if null or empty, use defaults; else project through
        // the parameter schema.
        let params = if params_json.is_null() {
            <T as PatternOperator>::default_params(self)
        } else {
            // Accept either a flat array (vector form) or an object (named form).
            let schema = <T as PatternOperator>::parameter_schema(self);
            let mut vec = vec![0.0; schema.len()];
            for (i, spec) in schema.iter().enumerate() {
                vec[i] = spec.default;
            }
            if let Some(arr) = params_json.as_array() {
                for (i, v) in arr.iter().enumerate().take(vec.len()) {
                    if let Some(f) = v.as_f64() { vec[i] = f; }
                }
            } else if let Some(obj) = params_json.as_object() {
                for (i, spec) in schema.iter().enumerate() {
                    if let Some(v) = obj.get(&spec.name).and_then(|x| x.as_f64()) {
                        vec[i] = v;
                    }
                }
            } else {
                return Err("params must be a JSON object or array".into());
            }
            // Clamp each.
            for (i, spec) in schema.iter().enumerate() {
                if let Some(v) = vec.get_mut(i) {
                    *v = spec.clamp(*v);
                }
            }
            <T as PatternOperator>::Params::from_vector(&vec)
        };
        <T as PatternOperator>::apply(self, nbhd, parcel_id, &params, seed)
    }
}

/// Add each of `new` to `all`, in place of the one with its id if there is one.
fn put<T: Clone>(all: &mut Vec<T>, new: &[T], id: impl Fn(&T) -> &String) {
    let at: std::collections::HashMap<String, usize> = all.iter().enumerate().map(|(i, x)| (id(x).clone(), i)).collect();
    for x in new {
        match at.get(id(x)) {
            Some(i) => all[*i] = x.clone(),
            None => all.push(x.clone()),
        }
    }
}

/// Apply a `Subdivision` to a neighborhood, returning a brand-new
/// `Neighborhood` with the source parcel(s) replaced.
pub fn apply_subdivision(nbhd: &Neighborhood, sub: &Subdivision) -> Neighborhood {
    let removed: std::collections::HashSet<&str> = sub
        .replaced_parcel_ids
        .iter()
        .map(|s| s.as_str())
        .collect();
    let mut new_parcels: Vec<Parcel> = nbhd
        .parcels
        .iter()
        .filter(|p| !removed.contains(p.id.as_str()))
        .cloned()
        .collect();
    new_parcels.extend(sub.new_parcels.iter().cloned());

    let mut new_open_space: Vec<street_smarts_core::nir::OpenSpace> = {
        let removed_os: std::collections::HashSet<&str> = sub
            .replaced_open_space_ids
            .iter()
            .map(|s| s.as_str())
            .collect();
        nbhd.open_space
            .iter()
            .filter(|o| !removed_os.contains(o.id.as_str()))
            .cloned()
            .collect()
    };
    new_open_space.extend(sub.new_open_space.iter().cloned());

    let mut new_buildings: Vec<street_smarts_core::nir::Building> = {
        let removed_b: std::collections::HashSet<&str> = sub
            .replaced_building_ids
            .iter()
            .map(|s| s.as_str())
            .collect();
        nbhd.buildings
            .iter()
            .filter(|b| !removed_b.contains(b.id.as_str()))
            .cloned()
            .collect()
    };
    new_buildings.extend(sub.new_buildings.iter().cloned());

    let mut new_streets = nbhd.streets.clone();
    put(&mut new_streets, &sub.new_streets, |s| &s.id);

    let mut new_activity_nodes = nbhd.activity_nodes.clone();
    put(&mut new_activity_nodes, &sub.new_activity_nodes, |a| &a.id);

    let mut new_boundaries = nbhd.boundaries.clone();
    new_boundaries.extend(sub.new_boundaries.iter().cloned());

    let mut new_pattern_fields = nbhd.pattern_fields.clone();
    new_pattern_fields.extend(sub.new_fields.iter().cloned());

    let mut new_trees = nbhd.trees.clone();
    new_trees.extend(sub.new_trees.iter().cloned());

    let mut new_ground_cover = nbhd.ground_cover.clone();
    new_ground_cover.extend(sub.new_ground_cover.iter().cloned());

    let mut new_transit = nbhd.transit.clone();
    new_transit.extend(sub.new_transit.iter().cloned());

    let mut out = nbhd.clone();
    out.trees = new_trees;
    out.ground_cover = new_ground_cover;
    out.transit = new_transit;
    out.parcels = new_parcels;
    out.open_space = new_open_space;
    out.buildings = new_buildings;
    out.streets = new_streets;
    out.activity_nodes = new_activity_nodes;
    out.boundaries = new_boundaries;
    out.pattern_fields = new_pattern_fields;
    out.metadata.label = format!(
        "{} — modified by {} (seed {})",
        out.metadata.label, sub.trace.operator_name, sub.trace.seed
    );
    out.id = format!("{}__{}+{}", nbhd.id, sub.trace.operator_name, sub.trace.seed);
    out
}
