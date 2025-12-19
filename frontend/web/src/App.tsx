import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface PortfolioData {
  id: string;
  name: string;
  encryptedWeight: number;
  publicAllocation: number;
  targetPercentage: number;
  timestamp: number;
  creator: string;
  isVerified?: boolean;
  decryptedValue?: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [portfolios, setPortfolios] = useState<PortfolioData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newPortfolioData, setNewPortfolioData] = useState({ name: "", weight: "", allocation: "" });
  const [selectedPortfolio, setSelectedPortfolio] = useState<PortfolioData | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [operationHistory, setOperationHistory] = useState<string[]>([]);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [showConnectPrompt, setShowConnectPrompt] = useState(false);
  const [activeFilter, setActiveFilter] = useState("all");

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized || fhevmInitializing) return;
      try {
        setFhevmInitializing(true);
        await initialize();
        addToHistory("FHEVM initialized");
      } catch (error) {
        console.error('Failed to initialize FHEVM:', error);
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };
    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadData();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };
    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        console.warn('No contract available');
        setPortfolios([]);
        return;
      }
      const businessIds = await contract.getAllBusinessIds();
      const portfoliosList: PortfolioData[] = [];
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          portfoliosList.push({
            id: businessId,
            name: businessData.name,
            encryptedWeight: 0,
            publicAllocation: Number(businessData.publicValue1) || 0,
            targetPercentage: Number(businessData.publicValue2) || 0,
            timestamp: Number(businessData.timestamp),
            creator: businessData.creator,
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {
          console.error('Error loading business data:', e);
        }
      }
      setPortfolios(portfoliosList);
      addToHistory(`Loaded ${portfoliosList.length} portfolios`);
    } catch (e) {
      console.error('Failed to load data from blockchain:', e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Failed to load data from blockchain" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setPortfolios([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setShowConnectPrompt(true);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to create" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Wait for FHEVM initialization" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setShowCreateModal(true);
  };

  const createPortfolio = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setCreating(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating with FHE..." });
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract");
      const weightValue = parseInt(newPortfolioData.weight) || 0;
      const businessId = `portfolio-${Date.now()}`;
      const encryptedResult = await encrypt(contractAddress, address, weightValue);
      const tx = await contract.createBusinessData(
        businessId,
        newPortfolioData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        parseInt(newPortfolioData.allocation) || 0,
        0,
        "Portfolio Weight"
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for transaction..." });
      await tx.wait();
      setTransactionStatus({ visible: true, status: "success", message: "Portfolio created!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      await loadData();
      setShowCreateModal(false);
      setNewPortfolioData({ name: "", weight: "", allocation: "" });
      addToHistory(`Created: ${newPortfolioData.name}`);
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Creation failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreating(false); 
    }
  };

  const handleDecryptClick = async (portfolioId: string) => {
    if (!isConnected) {
      setShowConnectPrompt(true);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to decrypt" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    return await decryptData(portfolioId);
  };

  const decryptData = async (portfolioId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      const businessData = await contractRead.getBusinessData(portfolioId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data verified on-chain" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        addToHistory(`Decrypted: ${storedValue} (verified)`);
        return storedValue;
      }
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      const encryptedValueHandle = await contractRead.getEncryptedValue(portfolioId);
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(portfolioId, abiEncodedClearValues, decryptionProof)
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption..." });
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      await loadData();
      setTransactionStatus({ visible: true, status: "success", message: "Data decrypted successfully!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      addToHistory(`Decrypted value: ${clearValue}`);
      return Number(clearValue);
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        await loadData();
        return null;
      }
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
  };

  const handleCheckAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) throw new Error("No contract");
      const available = await contract.isAvailable();
      if (available) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "FHE system available" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
        addToHistory("Checked system availability");
      }
    } catch (error) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Availability check failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const addToHistory = (entry: string) => {
    const timestamp = new Date().toLocaleTimeString();
    setOperationHistory(prev => [`[${timestamp}] ${entry}`, ...prev.slice(0, 9)]);
  };

  const filteredPortfolios = portfolios.filter(portfolio => {
    const matchesSearch = portfolio.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         portfolio.creator.toLowerCase().includes(searchTerm.toLowerCase());
    if (activeFilter === "verified") return matchesSearch && portfolio.isVerified;
    if (activeFilter === "unverified") return matchesSearch && !portfolio.isVerified;
    return matchesSearch;
  });

  const renderDashboard = () => {
    const totalPortfolios = portfolios.length;
    const verifiedPortfolios = portfolios.filter(p => p.isVerified).length;
    const avgAllocation = portfolios.length > 0 
      ? portfolios.reduce((sum, p) => sum + p.publicAllocation, 0) / portfolios.length 
      : 0;
    const recentPortfolios = portfolios.filter(p => 
      Date.now()/1000 - p.timestamp < 60 * 60 * 24 * 7
    ).length;

    return (
      <div className="dashboard-panels">
        <div className="panel">
          <h3>Total Portfolios</h3>
          <div className="stat-value">{totalPortfolios}</div>
          <div className="stat-trend">+{recentPortfolios} this week</div>
        </div>
        <div className="panel">
          <h3>Verified Assets</h3>
          <div className="stat-value">{verifiedPortfolios}/{totalPortfolios}</div>
          <div className="stat-trend">FHE Protected</div>
        </div>
        <div className="panel">
          <h3>Avg Allocation</h3>
          <div className="stat-value">{avgAllocation.toFixed(1)}%</div>
          <div className="stat-trend">Dynamic Rebalance</div>
        </div>
      </div>
    );
  };

  const renderChart = () => {
    const data = filteredPortfolios.slice(0, 5);
    if (data.length === 0) return <div className="empty-chart">No data available</div>;
    
    return (
      <div className="chart-container">
        {data.map((item, index) => (
          <div key={item.id} className="chart-row">
            <div className="chart-label">{item.name}</div>
            <div className="chart-bar-container">
              <div 
                className="chart-bar" 
                style={{ width: `${Math.min(100, item.publicAllocation)}%` }}
              >
                <span className="bar-value">{item.publicAllocation}%</span>
              </div>
            </div>
            <div className="chart-status">
              {item.isVerified ? "✅" : "🔒"}
            </div>
          </div>
        ))}
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="spinner"></div>
      <p>Loading Portfolio Rebalancer...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>FHE Portfolio Rebalancer</h1>
          <p>Confidential Crypto Asset Management</p>
        </div>
        <div className="header-actions">
          <button 
            onClick={handleCheckAvailability}
            className="action-btn"
          >
            Check FHE
          </button>
          <button 
            onClick={handleCreateClick} 
            className={`action-btn primary ${!isConnected || !isInitialized ? 'disabled' : ''}`}
          >
            + New Portfolio
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>

      {!isConnected && (
        <div className="connection-banner">
          <div className="banner-content">
            <span className="banner-icon">🔐</span>
            <div className="banner-text">
              <strong>Connect Wallet</strong> to initialize FHE SDK
            </div>
          </div>
        </div>
      )}

      {showConnectPrompt && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">
              <h2>Connect Wallet Required</h2>
              <button onClick={() => setShowConnectPrompt(false)} className="close-modal">×</button>
            </div>
            <div className="modal-body">
              <div className="connect-icon">🔐</div>
              <p>Wallet connection required for FHE operations</p>
              <div className="wallet-connect-center">
                <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
              </div>
            </div>
          </div>
        </div>
      )}

      <main className="main-content">
        <section className="dashboard-section">
          <h2>Portfolio Dashboard</h2>
          {renderDashboard()}
          
          <div className="chart-section">
            <h3>Asset Distribution</h3>
            {renderChart()}
          </div>
        </section>

        <section className="operations-section">
          <div className="section-header">
            <h2>Portfolio Management</h2>
            <div className="controls">
              <div className="search-box">
                <input
                  type="text"
                  placeholder="Search portfolios..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="search-input"
                />
              </div>
              <div className="filter-buttons">
                <button 
                  className={`filter-btn ${activeFilter === "all" ? "active" : ""}`}
                  onClick={() => setActiveFilter("all")}
                >
                  All
                </button>
                <button 
                  className={`filter-btn ${activeFilter === "verified" ? "active" : ""}`}
                  onClick={() => setActiveFilter("verified")}
                >
                  Verified
                </button>
                <button 
                  className={`filter-btn ${activeFilter === "unverified" ? "active" : ""}`}
                  onClick={() => setActiveFilter("unverified")}
                >
                  Unverified
                </button>
              </div>
              <button 
                onClick={loadData} 
                className="refresh-btn" 
                disabled={isRefreshing}
              >
                {isRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>

          <div className="portfolios-list">
            {filteredPortfolios.length === 0 ? (
              <div className="empty-state">
                <p>No portfolios found</p>
                <button 
                  className="action-btn primary"
                  onClick={handleCreateClick}
                >
                  Create First Portfolio
                </button>
              </div>
            ) : filteredPortfolios.map((portfolio) => (
              <div 
                className={`portfolio-item ${selectedPortfolio?.id === portfolio.id ? "selected" : ""} ${portfolio.isVerified ? "verified" : ""}`}
                key={portfolio.id}
                onClick={() => setSelectedPortfolio(portfolio)}
              >
                <div className="portfolio-header">
                  <h4>{portfolio.name}</h4>
                  <span className="portfolio-status">
                    {portfolio.isVerified ? "✅ Verified" : "🔒 Encrypted"}
                  </span>
                </div>
                <div className="portfolio-details">
                  <div className="detail">
                    <span>Allocation:</span>
                    <strong>{portfolio.publicAllocation}%</strong>
                  </div>
                  <div className="detail">
                    <span>Created:</span>
                    <strong>{new Date(portfolio.timestamp * 1000).toLocaleDateString()}</strong>
                  </div>
                  <div className="detail">
                    <span>Creator:</span>
                    <strong>{portfolio.creator.substring(0, 6)}...{portfolio.creator.substring(38)}</strong>
                  </div>
                </div>
                {portfolio.isVerified && portfolio.decryptedValue !== undefined && (
                  <div className="decrypted-value">
                    Decrypted Weight: {portfolio.decryptedValue}
                  </div>
                )}
                <div className="portfolio-actions">
                  {!portfolio.isVerified && (
                    <button 
                      className="decrypt-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDecryptClick(portfolio.id);
                      }}
                      disabled={!isConnected}
                    >
                      🔓 Decrypt
                    </button>
                  )}
                  <button className="details-btn">
                    View Details
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="history-section">
          <h3>Operation History</h3>
          <div className="history-list">
            {operationHistory.length === 0 ? (
              <div className="empty-history">No operations yet</div>
            ) : (
              operationHistory.map((entry, index) => (
                <div key={index} className="history-item">
                  {entry}
                </div>
              ))
            )}
          </div>
        </section>
      </main>

      {showCreateModal && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">
              <h2>New Portfolio</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">×</button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label>Portfolio Name *</label>
                <input 
                  type="text" 
                  value={newPortfolioData.name} 
                  onChange={(e) => setNewPortfolioData({...newPortfolioData, name: e.target.value})}
                  placeholder="Enter name..."
                />
              </div>
              <div className="form-group">
                <label>Encrypted Weight (Integer) *</label>
                <input 
                  type="number" 
                  value={newPortfolioData.weight} 
                  onChange={(e) => setNewPortfolioData({...newPortfolioData, weight: e.target.value})}
                  placeholder="Weight value..."
                />
                <div className="input-hint">FHE Encrypted Integer</div>
              </div>
              <div className="form-group">
                <label>Allocation Percentage *</label>
                <input 
                  type="number" 
                  min="0"
                  max="100"
                  value={newPortfolioData.allocation} 
                  onChange={(e) => setNewPortfolioData({...newPortfolioData, allocation: e.target.value})}
                  placeholder="0-100%"
                />
                <div className="input-hint">Public Data</div>
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button 
                onClick={createPortfolio} 
                disabled={creating || !newPortfolioData.name || !newPortfolioData.weight || !newPortfolioData.allocation}
                className="submit-btn"
              >
                {creating ? "Creating..." : "Create Portfolio"}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedPortfolio && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">
              <h2>Portfolio Details</h2>
              <button onClick={() => setSelectedPortfolio(null)} className="close-modal">×</button>
            </div>
            <div className="modal-body">
              <div className="detail-grid">
                <div className="detail-item">
                  <span>Name:</span>
                  <strong>{selectedPortfolio.name}</strong>
                </div>
                <div className="detail-item">
                  <span>Creator:</span>
                  <strong>{selectedPortfolio.creator.substring(0, 6)}...{selectedPortfolio.creator.substring(38)}</strong>
                </div>
                <div className="detail-item">
                  <span>Created:</span>
                  <strong>{new Date(selectedPortfolio.timestamp * 1000).toLocaleString()}</strong>
                </div>
                <div className="detail-item">
                  <span>Allocation:</span>
                  <strong>{selectedPortfolio.publicAllocation}%</strong>
                </div>
                <div className="detail-item">
                  <span>Encrypted Weight:</span>
                  <strong>
                    {selectedPortfolio.isVerified && selectedPortfolio.decryptedValue !== undefined 
                      ? `${selectedPortfolio.decryptedValue} (Decrypted)`
                      : "🔒 FHE Encrypted"
                    }
                  </strong>
                </div>
                <div className="detail-item">
                  <span>Status:</span>
                  <strong className={selectedPortfolio.isVerified ? "verified-text" : "encrypted-text"}>
                    {selectedPortfolio.isVerified ? "✅ Verified" : "🔒 Encrypted"}
                  </strong>
                </div>
              </div>
              
              {!selectedPortfolio.isVerified && (
                <div className="decrypt-section">
                  <button 
                    className="decrypt-btn large"
                    onClick={() => handleDecryptClick(selectedPortfolio.id)}
                    disabled={!isConnected}
                  >
                    🔓 Decrypt Weight
                  </button>
                  <p className="decrypt-hint">
                    This will perform offline FHE decryption and on-chain verification
                  </p>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button onClick={() => setSelectedPortfolio(null)} className="cancel-btn">Close</button>
            </div>
          </div>
        </div>
      )}

      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;