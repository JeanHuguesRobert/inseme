import React, { useState, useEffect } from "react";
import { getSupabase, getInstance } from "@inseme/cop-host";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

const COLORS = ["#4CAF50", "#F44336", "#9CA3AF", "#9333EA"];
import { countVoteOrientations } from "../../lib/vote-observation.js";

import HistoricalPropositions, { isCivicKudocracy } from "./HistoricalPropositions.jsx";

export default function VotingDashboard() {
  return isCivicKudocracy() ? <HistoricalPropositions /> : <LegacyVotingDashboard />;
}
function LegacyVotingDashboard() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadStats();

    const subscription = getSupabase()
      .channel("votes_changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "votes" }, () => {
        loadStats();
      })
      .subscribe();

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const loadStats = async () => {
    setLoading(true);
    setStats(null);
    try {
      const instanceId = getInstance()?.instanceId;
      if (!instanceId) throw new Error("Instance non déterminée");
      const client = getSupabase();
      const responses = await Promise.all([
        client
          .from("propositions")
          .select("*, proposition_tags(tag:tags(*))")
          .eq("instance_id", instanceId)
          .eq("status", "active"),
        client
          .from("votes")
          .select("*")
          .eq("instance_id", instanceId)
          .is("delegated_from_user_id", null),
        client.from("delegations").select("*").eq("instance_id", instanceId).eq("status", "active"),
        client.from("tags").select("*").eq("instance_id", instanceId),
      ]);
      if (responses.some((r) => r.error || !Array.isArray(r.data)))
        throw new Error("Données du tableau de bord non confirmées");
      const [propositions, votes, delegations, tags] = responses.map((r) => r.data);

      const propositionStats = propositions
        .map((prop) => {
          const propVotes = votes.filter((v) => v.proposition_id === prop.id);
          const counts = countVoteOrientations(propVotes);

          return {
            title: prop.title.substring(0, 30) + (prop.title.length > 30 ? "..." : ""),
            ...counts,
          };
        })
        .sort((a, b) => b.total - a.total)
        .slice(0, 10);

      const tagVotes = {};
      propositions.forEach((prop) => {
        (prop.proposition_tags || []).forEach((pt) => {
          if (!pt.tag) return;
          const tagName = pt.tag.name;
          const propVotes = votes.filter((v) => v.proposition_id === prop.id);

          if (!tagVotes[tagName]) {
            tagVotes[tagName] = { total: 0 };
          }

          tagVotes[tagName].total += countVoteOrientations(propVotes).total;
        });
      });

      const tagStats = Object.entries(tagVotes)
        .map(([name, data]) => ({
          name,
          total: data.total,
        }))
        .sort((a, b) => b.total - a.total)
        .slice(0, 8);

      const delegationsByTag = {};
      delegations.forEach((d) => {
        const tag = tags.find((t) => t.id === d.tag_id);
        if (tag) {
          delegationsByTag[tag.name] = (delegationsByTag[tag.name] || 0) + 1;
        }
      });

      const delegationStats = Object.entries(delegationsByTag)
        .map(([name, value]) => ({
          name,
          value,
        }))
        .sort((a, b) => b.value - a.value);

      const counts = countVoteOrientations(votes);
      setStats({
        totalPropositions: propositions.length,
        totalVotes: counts.total,
        totalDelegations: delegations.length,
        propositionStats,
        tagStats,
        delegationStats,
        voteDistribution: [
          { name: "Pour", value: counts.approve },
          { name: "Contre", value: counts.disapprove },
          { name: "Neutre", value: counts.blank },
          { name: "Faux Dilemme", value: counts.falseChoice },
        ],
      });
    } catch (error) {
      console.error("Statistiques non confirmées:", error);
      setStats(null);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="text-center py-12">
        <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-900"></div>
        <p className="text-gray-300 mt-4">Chargement des statistiques...</p>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="   shadow-md p-12 text-center">
        <p className="text-gray-300">Statistiques non disponibles.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard
          title="Propositions actives"
          value={stats.totalPropositions}
          color="bg-blue-900"
        />
        <StatCard title="Votes directs observés" value={stats.totalVotes} color="bg-green-600" />
        <StatCard
          title="Délégations actives observées"
          value={stats.totalDelegations}
          color="bg-yellow-600"
        />
      </div>

      <div className="   shadow-md p-6">
        <h3 className="text-xl font-bold text-gray-50 mb-4">
          Top 10 propositions par nombre de votes directs observés
        </h3>
        <ResponsiveContainer width="100%" height={400}>
          <BarChart data={stats.propositionStats} layout="vertical">
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis type="number" />
            <YAxis type="category" dataKey="title" width={150} />
            <Tooltip />
            <Legend />
            <Bar dataKey="approve" name="Pour" fill="#4CAF50" />
            <Bar dataKey="disapprove" name="Contre" fill="#F44336" />
            <Bar dataKey="blank" name="Neutre" fill="#9CA3AF" />
            <Bar dataKey="falseChoice" name="Faux Dilemme" fill="#9333EA" />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="   shadow-md p-6">
          <h3 className="text-xl font-bold text-gray-50 mb-4">
            Distribution des votes directs observés
          </h3>
          <ResponsiveContainer width="100%" height={300}>
            <PieChart>
              <Pie
                data={stats.voteDistribution}
                cx="50%"
                cy="50%"
                labelLine={false}
                label={({ name, value }) => `${name}: ${value}`}
                outerRadius={100}
                fill="#8884d8"
                dataKey="value"
              >
                {stats.voteDistribution.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={COLORS[index]} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </div>

        <div className="   shadow-md p-6">
          <h3 className="text-xl font-bold text-gray-50 mb-4">Tags les plus actifs</h3>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={stats.tagStats}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" />
              <YAxis />
              <Tooltip />
              <Bar dataKey="total" name="Votes" fill="#0A3F73" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {stats.delegationStats.length > 0 && (
        <div className="   shadow-md p-6">
          <h3 className="text-xl font-bold text-gray-50 mb-4">Délégations par tag</h3>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={stats.delegationStats}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" />
              <YAxis />
              <Tooltip />
              <Bar dataKey="value" name="Délégations" fill="#F54928" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="   shadow-md p-6">
        <h3 className="text-xl font-bold text-gray-50 mb-4">Engagement</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-blue-50 p-4 ">
            <p className="text-sm text-gray-300">Moyenne de votes par proposition</p>
            <p className="text-3xl font-bold text-blue-900">
              {stats.totalPropositions > 0
                ? (stats.totalVotes / stats.totalPropositions).toFixed(1)
                : 0}
            </p>
          </div>
          <div className="bg-green-50 p-4 ">
            <p className="text-sm text-gray-300">Moyenne de votes par utilisateur</p>
            <p className="text-3xl font-bold text-green-700">
              {stats.totalUsers > 0 ? (stats.totalVotes / stats.totalUsers).toFixed(1) : 0}
            </p>
          </div>
          <div className="bg-yellow-50 p-4 ">
            <p className="text-sm text-gray-300">Taux de délégation</p>
            <p className="text-3xl font-bold text-yellow-700">
              {stats.totalUsers > 0
                ? ((stats.totalDelegations / stats.totalUsers) * 100).toFixed(0)
                : 0}
              %
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({ title, value, color }) {
  return (
    <div className={`${color} text-bauhaus-white   shadow-md p-6`}>
      <p className="text-sm opacity-90">{title}</p>
      <p className="text-4xl font-bold mt-2">{value}</p>
    </div>
  );
}
