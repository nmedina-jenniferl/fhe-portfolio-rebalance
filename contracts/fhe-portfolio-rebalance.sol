pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract FHEPortfolioRebalancer is ZamaEthereumConfig {
    
    struct Portfolio {
        string portfolioId;                    
        euint32 encryptedWeights;              
        uint256 publicValue1;                  
        uint256 publicValue2;                  
        string description;                    
        address owner;                        
        uint256 timestamp;                     
        uint32 decryptedWeights;               
        bool isVerified;                       
    }
    
    mapping(string => Portfolio) public portfolios;
    string[] public portfolioIds;
    
    event PortfolioCreated(string indexed portfolioId, address indexed owner);
    event DecryptionVerified(string indexed portfolioId, uint32 decryptedWeights);
    
    constructor() ZamaEthereumConfig() {
    }
    
    function createPortfolio(
        string calldata portfolioId,
        externalEuint32 encryptedWeights,
        bytes calldata inputProof,
        uint256 publicValue1,
        uint256 publicValue2,
        string calldata description
    ) external {
        require(bytes(portfolios[portfolioId].portfolioId).length == 0, "Portfolio already exists");
        
        require(FHE.isInitialized(FHE.fromExternal(encryptedWeights, inputProof)), "Invalid encrypted input");
        
        portfolios[portfolioId] = Portfolio({
            portfolioId: portfolioId,
            encryptedWeights: FHE.fromExternal(encryptedWeights, inputProof),
            publicValue1: publicValue1,
            publicValue2: publicValue2,
            description: description,
            owner: msg.sender,
            timestamp: block.timestamp,
            decryptedWeights: 0,
            isVerified: false
        });
        
        FHE.allowThis(portfolios[portfolioId].encryptedWeights);
        FHE.makePubliclyDecryptable(portfolios[portfolioId].encryptedWeights);
        
        portfolioIds.push(portfolioId);
        
        emit PortfolioCreated(portfolioId, msg.sender);
    }
    
    function verifyDecryption(
        string calldata portfolioId, 
        bytes memory abiEncodedClearValue,
        bytes memory decryptionProof
    ) external {
        require(bytes(portfolios[portfolioId].portfolioId).length > 0, "Portfolio does not exist");
        require(!portfolios[portfolioId].isVerified, "Data already verified");
        
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(portfolios[portfolioId].encryptedWeights);
        
        FHE.checkSignatures(cts, abiEncodedClearValue, decryptionProof);
        
        uint32 decodedValue = abi.decode(abiEncodedClearValue, (uint32));
        
        portfolios[portfolioId].decryptedWeights = decodedValue;
        portfolios[portfolioId].isVerified = true;
        
        emit DecryptionVerified(portfolioId, decodedValue);
    }
    
    function getEncryptedWeights(string calldata portfolioId) external view returns (euint32) {
        require(bytes(portfolios[portfolioId].portfolioId).length > 0, "Portfolio does not exist");
        return portfolios[portfolioId].encryptedWeights;
    }
    
    function getPortfolio(string calldata portfolioId) external view returns (
        string memory portfolioId_,
        uint256 publicValue1,
        uint256 publicValue2,
        string memory description,
        address owner,
        uint256 timestamp,
        bool isVerified,
        uint32 decryptedWeights
    ) {
        require(bytes(portfolios[portfolioId].portfolioId).length > 0, "Portfolio does not exist");
        Portfolio storage data = portfolios[portfolioId];
        
        return (
            data.portfolioId,
            data.publicValue1,
            data.publicValue2,
            data.description,
            data.owner,
            data.timestamp,
            data.isVerified,
            data.decryptedWeights
        );
    }
    
    function getAllPortfolioIds() external view returns (string[] memory) {
        return portfolioIds;
    }
    
    function isAvailable() public pure returns (bool) {
        return true;
    }
}